import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  writeFile,
  readFile,
  rm,
  symlink,
  mkdir,
  readdir,
  utimes,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { execute } from "./application-worker/operations.mjs";
import { command, digest } from "./application-worker/tools.mjs";
import { createWorker } from "./application-worker.mjs";
const tex =
  "\\documentclass{article}\n\\usepackage{hyperref}\n\\begin{document}CV \\href{https://example.org}{Example}\\end{document}\n";

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "dossier-worker-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const repo = path.join(root, "repo");
  await command("git", ["init", "--initial-branch=master", repo]);
  for (const name of ["cv.tex", "letter.tex"])
    await writeFile(path.join(repo, name), tex);
  await command("git", ["-C", repo, "add", "."]);
  await command("git", [
    "-C",
    repo,
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=test@example.org",
    "commit",
    "-m",
    "Base",
  ]);
  const agent = path.resolve("scripts/application-worker/fixtures/agent.mjs");
  const config = {
    repository: repo,
    data: path.join(root, "data"),
    exports: path.join(root, "exports"),
    codex: agent,
    claude: agent,
    token: "x".repeat(32),
  };
  return {
    config,
    repo,
    root,
    operation: (input, key = "test") =>
      execute(config, input, new AbortController().signal, key),
  };
}

test("isolates Git edits, preserves exact source bytes, compiles and exports immutable packages", async (t) => {
  const { config, repo, operation } = await fixture(t);
  const inspected = await operation({
    kind: "inspect",
    repository: repo,
    baseRef: "HEAD",
    cvPath: "cv.tex",
    letterPath: "letter.tex",
    editablePaths: ["cv.tex", "letter.tex"],
  });
  assert.equal(inspected.files["cv.tex"], tex);
  await operation({
    kind: "worktree",
    baseRef: "HEAD",
    repository: repo,
    applicationId: "app1",
    commit: inspected.commit,
  });
  const edited = tex.replace("CV", "Tailored CV");
  const diff = await operation({
    kind: "apply",
    applicationId: "app1",
    expected: { "cv.tex": digest(tex) },
    files: [{ path: "cv.tex", content: edited }],
  });
  assert.match(diff.diff, /Tailored CV/);
  assert.equal(await readFile(path.join(repo, "cv.tex"), "utf8"), tex);
  const compiled = await operation(
    {
      kind: "compile",
      applicationId: "app1",
      entrypoint: "cv.tex",
      engine: "pdflatex",
      expected: { "cv.tex": digest(edited), "letter.tex": digest(tex) },
    },
    "compile1",
  );
  assert.equal(compiled.pages, 1);
  assert.match(compiled.text, /Tailored CV/);
  const merged = await operation(
    { kind: "merge", documents: [compiled, compiled] },
    "merge1",
  );
  assert.equal(merged.pages, 2);
  const output = {
    kind: "export",
    folder: "dossier-app1",
    fileName: "BenHamouda_Dhia.pdf",
    version: 1,
    ...merged,
  };
  await operation(output, "export1");
  assert.equal(
    digest(
      await readFile(
        path.join(config.exports, "dossier-app1", "BenHamouda_Dhia.pdf"),
      ),
    ),
    merged.checksum,
  );
  await assert.rejects(
    operation({ ...output, ...compiled }),
    /different bytes/,
  );
  await assert.rejects(
    operation({
      kind: "apply",
      applicationId: "app1",
      expected: { "cv.tex": digest(tex) },
      files: [{ path: "cv.tex", content: edited }],
    }),
    /changed after launch/,
  );
});

test("rejects traversal, symbolic links, unauthorized replacements and modified PDF bytes", async (t) => {
  const { config, repo, operation } = await fixture(t);
  const commit = await command("git", ["-C", repo, "rev-parse", "HEAD"]);
  await operation({
    kind: "worktree",
    baseRef: "HEAD",
    repository: repo,
    applicationId: "app1",
    commit,
  });
  await symlink(
    "/etc/passwd",
    path.join(config.data, "worktrees", "app1", "unsafe.tex"),
  );
  await assert.rejects(
    operation({
      kind: "apply",
      applicationId: "app1",
      expected: { "unsafe.tex": "" },
      files: [{ path: "unsafe.tex", content: "x" }],
    }),
    /Symbolic links/,
  );
  await assert.rejects(
    operation({
      kind: "apply",
      applicationId: "app1",
      expected: { "cv.tex": digest(tex) },
      files: [{ path: "../cv.tex", content: "x" }],
    }),
    /Unauthorized/,
  );
  await assert.rejects(
    operation({
      kind: "pdf",
      documents: [{ data: "YWJj", checksum: "wrong" }],
    }),
    /checksum/,
  );
  await assert.rejects(
    operation({
      kind: "export",
      folder: "../bad",
      fileName: "bad.pdf",
      version: 1,
    }),
    /identifier/,
  );
  await assert.rejects(
    operation({
      kind: "generate",
      provider: "codex",
      model: "unavailable",
      effort: "medium",
      schema: {},
      prompt: "test",
    }),
    /advertised model/,
  );
});

test("rejects comment-only replacements without changing any sources", async (t) => {
  const { config, repo, operation } = await fixture(t);
  const commit = await command("git", ["-C", repo, "rev-parse", "HEAD"]);
  await operation({ kind: "worktree", baseRef: "HEAD", repository: repo, applicationId: "app1", commit });
  await assert.rejects(operation({
    kind: "apply",
    applicationId: "app1",
    expected: { "letter.tex": digest(tex), "cv.tex": digest(tex) },
    files: [
      { path: "letter.tex", content: tex.replace("CV", "Letter") },
      { path: "cv.tex", content: "% Cannot meet the one-page requirement.\n" },
    ],
  }), /only comments or whitespace: cv\.tex.*Cannot meet the one-page requirement/);
  assert.equal(await readFile(path.join(config.data, "worktrees", "app1", "letter.tex"), "utf8"), tex);
  assert.equal(await readFile(path.join(config.data, "worktrees", "app1", "cv.tex"), "utf8"), tex);
});

test("rejects source or branch changes before compilation", async (t) => {
  const { config, repo, operation } = await fixture(t);
  const commit = await command("git", ["-C", repo, "rev-parse", "HEAD"]);
  await operation({
    kind: "worktree",
    baseRef: "HEAD",
    repository: repo,
    applicationId: "app1",
    commit,
  });
  const root = path.join(config.data, "worktrees", "app1");
  await writeFile(path.join(root, "cv.tex"), tex + "% manual change");
  await assert.rejects(
    operation({
      kind: "compile",
      applicationId: "app1",
      entrypoint: "cv.tex",
      engine: "pdflatex",
      expected: { "cv.tex": digest(tex) },
    }),
    /changed before compilation/,
  );
  await command("git", ["-C", root, "checkout", "-b", "manual-branch"]);
  await assert.rejects(
    operation({
      kind: "apply",
      applicationId: "app1",
      expected: { "cv.tex": digest(tex) },
      files: [{ path: "cv.tex", content: tex }],
    }),
    /branch changed/,
  );
});

test("compiles the committed base CV in a temporary worktree and refreshes its reference", async (t) => {
  const { config, repo, operation } = await fixture(t);
  await mkdir(path.join(repo, "sources"));
  await writeFile(path.join(repo, "sources", "Base CV.tex"),
    "\\documentclass{article}\n\\begin{document}\\input{summary}\\newpage Second page\\end{document}\n");
  await writeFile(path.join(repo, "summary.tex"), "Committed base CV");
  await command("git", ["-C", repo, "add", "."]);
  await command("git", ["-C", repo, "-c", "user.name=Fixture", "-c", "user.email=test@example.org", "commit", "-m", "Nested CV"]);
  const baseCommit = await command("git", ["-C", repo, "rev-parse", "HEAD"]);
  await command("git", ["-C", repo, "tag", "saved-base"]);
  await writeFile(path.join(repo, "summary.tex"), "New committed CV");
  await command("git", ["-C", repo, "add", "."]);
  await command("git", ["-C", repo, "-c", "user.name=Fixture", "-c", "user.email=test@example.org", "commit", "-m", "Updated CV"]);
  const currentCommit = await command("git", ["-C", repo, "rev-parse", "HEAD"]);
  await writeFile(path.join(repo, "summary.tex"), "Uncommitted CV");
  await operation({ kind: "worktree", baseRef: "HEAD", repository: repo, applicationId: "existing", commit: currentCommit });
  const applicationSource = path.join(config.data, "worktrees", "existing", "cv.tex");
  await writeFile(applicationSource, tex.replace("CV", "Existing application CV"));
  const status = await command("git", ["-C", repo, "status", "--porcelain"]);
  const branches = await command("git", ["-C", repo, "branch"]);
  const worktrees = await command("git", ["-C", repo, "worktree", "list", "--porcelain"]);
  const input = { kind: "base-resume", repository: repo, baseRef: "saved-base", entrypoint: "sources/Base CV.tex", engine: "pdflatex" };
  const compiled = await operation(input, "base-cv");
  assert.equal(compiled.commit, baseCommit);
  assert.equal(compiled.pages, 2);
  assert.match(compiled.text, /Committed base CV/);
  assert.doesNotMatch(compiled.text, /New committed|Uncommitted|Existing application/);
  assert.equal(digest(Buffer.from(compiled.data, "base64")), compiled.checksum);
  assert.equal(Buffer.from(compiled.data, "base64").subarray(0, 5).toString(), "%PDF-");
  const fresh = await operation({ ...input, baseRef: "HEAD" }, "fresh-base-cv");
  assert.equal(fresh.commit, currentCommit);
  assert.match(fresh.text, /New committed CV/);
  assert.equal(await readFile(path.join(repo, "summary.tex"), "utf8"), "Uncommitted CV");
  assert.match(await readFile(applicationSource, "utf8"), /Existing application CV/);
  assert.equal(await command("git", ["-C", repo, "status", "--porcelain"]), status);
  assert.equal(await command("git", ["-C", repo, "branch"]), branches);
  assert.equal(await command("git", ["-C", repo, "worktree", "list", "--porcelain"]), worktrees);
  assert.deepEqual(await readdir(path.join(config.data, "operations")), []);
});

test("cleans up base CV worktrees after compilation errors and rejects unsafe inputs", async (t) => {
  const { config, repo, operation } = await fixture(t);
  await writeFile(path.join(repo, "broken.tex"), "\\documentclass{article}\\begin{document}\\undefinedcommand\\end{document}");
  await writeFile(path.join(repo, "notes.txt"), "Not LaTeX");
  await symlink("cv.tex", path.join(repo, "linked.tex"));
  await command("git", ["-C", repo, "add", "."]);
  await command("git", ["-C", repo, "-c", "user.name=Fixture", "-c", "user.email=test@example.org", "commit", "-m", "Invalid sources"]);
  const worktrees = await command("git", ["-C", repo, "worktree", "list", "--porcelain"]);
  const input = { kind: "base-resume", repository: repo, baseRef: "HEAD", entrypoint: "cv.tex", engine: "pdflatex" };
  for (const [changes, expected] of [
    [{ entrypoint: "broken.tex" }, /latexmk failed/],
    [{ entrypoint: "../cv.tex" }, /relative path/],
    [{ entrypoint: "linked.tex" }, /Symbolic links/],
    [{ entrypoint: "missing.tex" }, /ENOENT/],
    [{ entrypoint: "notes.txt" }, /\.tex CV entrypoint/],
    [{ entrypoint: "-evil.tex" }, /\.tex CV entrypoint/],
    [{ engine: "unsupported" }, /Unsupported LaTeX engine/],
    [{ baseRef: "-HEAD" }, /Invalid base reference/],
    [{ baseRef: "missing-ref" }, /git failed/],
    [{ repository: path.join(repo, "missing") }, /ENOENT/],
  ]) {
    await assert.rejects(operation({ ...input, ...changes }), expected);
    assert.equal(await command("git", ["-C", repo, "worktree", "list", "--porcelain"]), worktrees);
    assert.deepEqual(await readdir(path.join(config.data, "operations")), []);
  }
  config.repositoryRoot = path.join(config.data);
  await assert.rejects(operation(input), /shared repository root/);
});

test("removes a temporary base CV worktree when compilation is cancelled", async (t) => {
  const { config, repo } = await fixture(t);
  await writeFile(path.join(repo, "cv.tex"), "\\documentclass{article}\\begin{document}\\loop\\iftrue\\repeat\\end{document}");
  await command("git", ["-C", repo, "add", "."]);
  await command("git", ["-C", repo, "-c", "user.name=Fixture", "-c", "user.email=test@example.org", "commit", "-m", "Slow CV"]);
  const worktrees = await command("git", ["-C", repo, "worktree", "list", "--porcelain"]);
  const controller = new AbortController();
  const pending = execute(config, {
    kind: "base-resume", repository: repo, baseRef: "HEAD", entrypoint: "cv.tex", engine: "pdflatex",
  }, controller.signal, "cancel-base");
  const rejected = assert.rejects(pending, /Cancelled|aborted/);
  let started = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    const directories = await readdir(path.join(config.data, "operations")).catch(() => []);
    if (directories.length) {
      const build = path.join(config.data, "operations", directories[0], "checkout", ".dossier-build", "cancel-base");
      started = await readFile(path.join(build, "cv.log")).then(() => true, () => false);
      if (started) break;
    }
    await delay(20);
  }
  controller.abort();
  await rejected;
  assert.equal(started, true);
  assert.equal(await command("git", ["-C", repo, "worktree", "list", "--porcelain"]), worktrees);
  assert.deepEqual(await readdir(path.join(config.data, "operations")), []);
});

test("uses structured generation through both subscription CLI adapters", async (t) => {
  const { operation } = await fixture(t);
  for (const provider of ["codex", "claude"]) {
    const model = provider === "codex" ? "fixture" : "sonnet";
    const result = await operation(
      {
        kind: "generate",
        provider,
        model,
        effort: "medium",
        schema: { type: "object" },
        prompt: "Write an email.",
      },
      provider,
    );
    assert.equal(result.subject, "Application for Researcher");
  }
});

test("researches with web tools only, LinkedIn fetches refused and Claude's fetches through the egress proxy", async (t) => {
  const { operation } = await fixture(t);
  const ask = (provider, model) => operation({ kind: "research", provider, model, effort: "medium", schema: { type: "object" }, prompt: "RESEARCH FIXTURE" }, provider);
  const claude = await ask("claude", "sonnet");
  const tools = claude.args[claude.args.indexOf("--tools") + 1];
  assert.equal(tools, "WebSearch,WebFetch");
  assert.ok(claude.args.includes("WebFetch(domain:linkedin.com)") && claude.args.includes("WebFetch(domain:*.linkedin.com)"));
  assert.equal(claude.args[claude.args.indexOf("--mcp-config") + 1], '{"mcpServers":{}}');
  assert.match(claude.proxy, /^http:\/\/127\.0\.0\.1:\d+$/);
  const codex = await ask("codex", "fixture");
  assert.ok(codex.args.includes('web_search="live"'));
  for (const feature of ["shell_tool", "unified_exec", "browser_use", "computer_use", "plugins"]) assert.ok(codex.args.includes(`features.${feature}=false`), feature);
  await assert.rejects(operation({ kind: "research", provider: "claude", model: "sonnet", schema: { type: "object" }, prompt: "x".repeat(200_001) }, "claude"), /Invalid research request/);
});

test("authenticates HTTP operations and replays durable successful receipts after restart", async (t) => {
  const { config } = await fixture(t);
  let worker = await createWorker(config);
  const listen = () =>
    new Promise((resolve) => worker.server.listen(0, "127.0.0.1", resolve));
  await listen();
  let base = `http://127.0.0.1:${worker.server.address().port}`;
  const headers = {
    authorization: `Bearer ${config.token}`,
    "content-type": "application/json",
  };
  assert.equal((await fetch(`${base}/health`)).status, 401);
  const input = { kind: "capabilities", provider: "claude" };
  assert.equal(
    (
      await fetch(`${base}/operations/receipt`, {
        method: "POST",
        headers,
        body: JSON.stringify(input),
      })
    ).status,
    202,
  );
  let result;
  for (let i = 0; i < 100; i++) {
    result = await (
      await fetch(`${base}/operations/receipt`, { headers })
    ).json();
    if (result.status === "DONE") break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.equal(result.status, "DONE");
  await worker.close();
  worker = await createWorker(config);
  await listen();
  base = `http://127.0.0.1:${worker.server.address().port}`;
  t.after(() => worker.close());
  const replay = await (
    await fetch(`${base}/operations/receipt`, { headers })
  ).json();
  assert.deepEqual(replay, result);
  assert.equal(
    (
      await fetch(`${base}/operations/receipt`, {
        method: "POST",
        headers,
        body: JSON.stringify({ kind: "different" }),
      })
    ).status,
    422,
  );
});

test("runs browser steps beside a long main operation and prunes day-old browser receipts", async (t) => {
  const data = await mkdtemp(path.join(tmpdir(), "dossier-worker-lanes-"));
  t.after(() => rm(data, { recursive: true, force: true }));
  await mkdir(path.join(data, "receipts"));
  const old = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  for (const [name, kind] of [["old-browser", "browser"], ["old-main", "generate"]]) {
    const file = path.join(data, "receipts", `${name}.json`);
    await writeFile(file, JSON.stringify({ status: "DONE", hash: "h", kind, result: {} }));
    await utimes(file, old, old);
  }
  let release;
  const blocked = new Promise((resolve) => { release = resolve; });
  const config = { token: "t".repeat(32), data };
  const worker = await createWorker(config, { executeOperation: async (_config, input) => (input.kind === "generate" ? blocked : { done: input.kind }) });
  t.after(() => worker.close());
  assert.deepEqual((await readdir(path.join(data, "receipts"))).sort(), ["old-main.json"]);
  await new Promise((resolve) => worker.server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${worker.server.address().port}`;
  const headers = { authorization: `Bearer ${config.token}`, "content-type": "application/json" };
  const post = (key, input) => fetch(`${base}/operations/${key}`, { method: "POST", headers, body: JSON.stringify(input) });
  const status = async (key) => (await (await fetch(`${base}/operations/${key}`, { headers })).json()).status;
  await post("long", { kind: "generate" });
  await post("step", { kind: "browser", command: "status" });
  for (let i = 0; i < 100 && (await status("step")) !== "DONE"; i++) await delay(10);
  assert.equal(await status("step"), "DONE");
  assert.equal(await status("long"), "RUNNING");
  release({});
});

test("discovers nested TeX sources and uses the selected repository rather than the initial folder", async (t) => {
  const { config, repo, root, operation } = await fixture(t);
  const other = path.join(root, "other project");
  await command("git", ["clone", repo, other]);
  await mkdir(path.join(other, "sections"));
  await writeFile(
    path.join(other, "sections", "skills.tex"),
    "Verified skills",
  );
  await writeFile(path.join(other, "notes.txt"), "Not a source");
  await symlink("/etc/passwd", path.join(other, "unsafe.tex"));
  const listing = await operation(
    { kind: "repository", repository: other },
    "list",
  );
  assert.equal(listing.repository, other);
  assert.deepEqual(listing.files, [
    "cv.tex",
    "letter.tex",
    "sections/skills.tex",
  ]);
  const folders = await operation(
    { kind: "directories", directory: root },
    "folders",
  );
  assert.ok(folders.folders.some((folder) => folder.path === other));
  assert.equal(folders.isRepository, false);
  const selected = await operation(
    { kind: "directories", directory: other },
    "selected",
  );
  assert.equal(selected.isRepository, true);
  await assert.rejects(
    operation(
      { kind: "repository", repository: path.join(other, "sections") },
      "subfolder",
    ),
    /repository root/,
  );
  const inspected = await operation(
    {
      kind: "inspect",
      repository: other,
      baseRef: "HEAD",
      cvPath: "cv.tex",
      letterPath: "letter.tex",
      editablePaths: ["cv.tex", "letter.tex"],
    },
    "inspect-other",
  );
  await operation(
    {
      kind: "worktree",
      baseRef: "HEAD",
      repository: other,
      applicationId: "other-app",
      commit: inspected.commit,
    },
    "other-worktree",
  );
  assert.equal(
    await command("git", ["-C", repo, "branch", "--list", "dossier-other-app"]),
    "",
  );
  assert.equal(
    await command("git", [
      "-C",
      other,
      "branch",
      "--list",
      "dossier-other-app",
    ]),
    "+ dossier-other-app",
  );
  await assert.rejects(
    operation(
      {
        kind: "worktree",
        baseRef: "HEAD",
        repository: config.repository,
        applicationId: "other-app",
        commit: inspected.commit,
      },
      "wrong-repository",
    ),
    /belongs to another repository/,
  );
});

test("new applications start from the chosen base branch and revisions commit on the same branch", async (t) => {
  const { config, repo, operation } = await fixture(t);
  await command("git", ["-C", repo, "branch", "-M", "master"]);
  await command("git", ["-C", repo, "config", "user.name", "Fixture"]);
  await command("git", ["-C", repo, "config", "user.email", "test@example.org"]);
  const master = await command("git", ["-C", repo, "rev-parse", "master"]);
  await command("git", ["-C", repo, "checkout", "-b", "other"]);
  await writeFile(path.join(repo, "cv.tex"), "Other branch");
  await command("git", ["-C", repo, "commit", "-am", "Other"]);
  const project = { repository: repo, baseRef: "master", cvPath: "cv.tex", letterPath: "letter.tex", editablePaths: ["cv.tex", "letter.tex"] };
  const inspected = await operation({ kind: "inspect", ...project });
  assert.equal(inspected.commit, master);
  assert.equal(inspected.files["cv.tex"], tex);
  await assert.rejects(operation({ kind: "worktree", baseRef: "master", repository: repo, applicationId: "stale", commit: await command("git", ["-C", repo, "rev-parse", "HEAD"]) }), /master changed after launch/);
  await operation({ kind: "worktree", baseRef: "master", repository: repo, applicationId: "revision", commit: inspected.commit });
  let previous = tex;
  let parent = master;
  for (const content of [tex.replace("CV", "First CV"), tex.replace("CV", "Second CV")]) {
    await operation({ kind: "apply", applicationId: "revision", expected: { "cv.tex": digest(previous) }, files: [{ path: "cv.tex", content }] });
    const result = await operation({ kind: "commit", applicationId: "revision", expected: { "cv.tex": digest(content) } });
    const worktree = path.join(config.data, "worktrees", "revision");
    assert.equal(await command("git", ["-C", worktree, "rev-parse", "HEAD^"]), parent);
    assert.equal(await command("git", ["-C", worktree, "status", "--porcelain"]), "");
    const revision = await operation({ kind: "inspect", ...project, applicationId: "revision" });
    assert.equal(revision.files["cv.tex"], content);
    parent = result.commit;
    previous = content;
  }
  assert.equal(await command("git", ["-C", repo, "rev-parse", "master"]), master);
  assert.equal(await command("git", ["-C", repo, "branch", "--show-current"]), "other");
  await assert.rejects(operation({ kind: "apply", applicationId: "revision", expected: { "cv.tex": digest(previous) }, files: [{ path: "cv-company.tex", content: tex }] }), /Unauthorized replacement path.*cv-company.tex/);
});

test("reads read-only templates from the base branch, not the checked-out files", async (t) => {
  const { repo, operation } = await fixture(t);
  const git = (...args) => command("git", ["-C", repo, "-c", "user.name=Fixture", "-c", "user.email=test@example.org", ...args]);
  await git("checkout", "-q", "-b", "base/phd");
  await writeFile(path.join(repo, "eeg.tex"), "Preserve my finished EEG letter.");
  await writeFile(path.join(repo, "education.md"), "Supported course facts.");
  await symlink(path.join(repo, "education.md"), path.join(repo, "unsafe.md"));
  await git("add", ".");
  await git("commit", "-qm", "PhD letters");
  await git("checkout", "-q", "master");
  const project = { repository: repo, baseRef: "base/phd", cvPath: "cv.tex", letterPath: "letter.tex", editablePaths: ["cv.tex", "letter.tex"], contextPaths: ["eeg.tex", "education.md"] };
  const inspected = await operation({ kind: "inspect", ...project });
  assert.deepEqual(inspected.readOnlyFiles, { "eeg.tex": "Preserve my finished EEG letter.", "education.md": "Supported course facts." });
  assert.equal(inspected.files["eeg.tex"], undefined);
  await assert.rejects(operation({ kind: "inspect", ...project, baseRef: "master" }), /eeg.tex isn't a file on master/);
  await assert.rejects(operation({ kind: "inspect", ...project, contextPaths: ["unsafe.md"] }), /unsafe.md isn't a file on base\/phd/);
  await assert.rejects(operation({ kind: "inspect", ...project, contextPaths: ["../outside.md"] }), /relative path/);
});

test("copies exact template dependencies into the application branch and records a unified diff", async (t) => {
  const { repo, config, operation } = await fixture(t);
  const project = { repository: repo, baseRef: "master", cvPath: "cv.tex", letterPath: "letter.tex", editablePaths: ["cv.tex", "letter.tex"] };
  const inspected = await operation({ kind: "inspect", ...project });
  const header = "\\newcommand{\\myheader}{Preserved header}\n";
  await operation({ kind: "worktree", ...project, applicationId: "template-deps", commit: inspected.commit, contextFiles: { "headers/phd.tex": header } });
  assert.equal(await readFile(path.join(config.data, "worktrees/template-deps/headers/phd.tex"), "utf8"), header);
  await assert.rejects(readFile(path.join(repo, "headers/phd.tex")), /ENOENT/);
  await assert.rejects(operation({ kind: "worktree", ...project, applicationId: "template-deps", commit: inspected.commit, contextFiles: { "cv.tex": "forbidden" } }), /cannot replace an editable/);
  const compared = await operation({ kind: "compare-template", before: "Original paragraph\n", after: "Tailored paragraph\n" });
  assert.match(compared.diff, /-Original paragraph\n\+Tailored paragraph/);
});

test("writes follow-up letters on their own branch from a base branch, one commit per version, in a worktree removed after each run", async (t) => {
  const { config, repo, operation } = await fixture(t);
  await command("git", ["-C", repo, "config", "user.name", "Fixture"]);
  await command("git", ["-C", repo, "config", "user.email", "test@example.org"]);
  await command("git", ["-C", repo, "checkout", "-q", "-b", "base/phd"]);
  const base = tex.replace("CV", "PhD letter");
  await writeFile(path.join(repo, "letter.tex"), base);
  await command("git", ["-C", repo, "commit", "-qam", "PhD base"]);
  await command("git", ["-C", repo, "checkout", "-q", "master"]);
  const worktree = path.join(config.data, "worktrees", "app1-followup");
  const run = { repository: repo, applicationId: "app1", followup: true };
  let previous = base;
  let parent = await command("git", ["-C", repo, "rev-parse", "base/phd"]);
  for (const [index, content] of [tex.replace("CV", "Follow-up one"), tex.replace("CV", "Follow-up two")].entries()) {
    const opened = await operation({ kind: "worktree", ...run, baseRef: "base/phd", letterPath: "letter.tex" });
    assert.deepEqual(opened, { branch: "dossier-app1-followup", created: index === 0, commit: parent, files: { "letter.tex": previous } });
    await operation({ kind: "apply", ...run, expected: { "letter.tex": digest(previous) }, files: [{ path: "letter.tex", content }] });
    const compiled = await operation({ kind: "compile", ...run, entrypoint: "letter.tex", engine: "pdflatex", expected: { "letter.tex": digest(content) } });
    assert.equal(compiled.pages, 1);
    await assert.rejects(operation({ kind: "commit", ...run, message: "Update", expected: { "letter.tex": digest(content) } }), /Name the follow-up letter/);
    const committed = await operation({ kind: "commit", ...run, message: `Follow-up letter v${index + 1}`, expected: { "letter.tex": digest(content) } });
    assert.equal(await command("git", ["-C", repo, "log", "-1", "--format=%s %P", committed.commit]), `Follow-up letter v${index + 1} ${parent}`);
    await operation({ kind: "remove-worktree", ...run });
    await assert.rejects(readFile(path.join(worktree, "letter.tex")), /ENOENT/);
    parent = committed.commit;
    previous = content;
  }
  assert.equal(await command("git", ["-C", repo, "show", "master:letter.tex"], { trim: false }), tex);
  assert.equal(await command("git", ["-C", repo, "show", "base/phd:letter.tex"], { trim: false }), base);
  // A worktree left by a run that stopped is replaced, and its unfinished edit dropped.
  await operation({ kind: "worktree", ...run, baseRef: "base/phd", letterPath: "letter.tex" });
  await writeFile(path.join(worktree, "letter.tex"), "unfinished");
  assert.equal((await operation({ kind: "worktree", ...run, baseRef: "base/phd", letterPath: "letter.tex" })).files["letter.tex"], previous);
  await operation({ kind: "remove-worktree", ...run });
  await assert.rejects(operation({ kind: "worktree", ...run, applicationId: "app2", baseRef: "--output=x", letterPath: "letter.tex" }), /Invalid base reference/);
  await assert.rejects(operation({ kind: "worktree", ...run, applicationId: "app2", baseRef: "base/missing", letterPath: "letter.tex" }));
  await assert.rejects(operation({ kind: "remove-worktree", repository: repo, applicationId: "app1" }), /Only a follow-up/);
  await assert.rejects(operation({ kind: "apply", applicationId: "app1", expected: { "letter.tex": digest(previous) }, files: [{ path: "letter.tex", content: tex }] }), /ENOENT|relative path|No such file|not a git repository|cannot change to/i);
});
