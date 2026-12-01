# Application preparation

Btalalos adds Git-based LaTeX preparation alongside Dossier's native document editor. Start with the [Linux and Windows installation guide](installation.md) for operating-system prerequisites and host-service networking. Windows users run the worker and tools inside WSL2; native PowerShell execution is not covered.

The recommended deployment is now the [containerized worker](container-worker.md): Git, TeX, Python, Poppler, and PyMuPDF run in Docker, while the host companion handles your existing CLI login and folder opening. The following **Host worker** section is the retained all-host alternative. The configuration and workflow sections apply to both deployments; use the container guide's automatically configured worker URL when choosing Docker.

## Host worker

Btalalos stays in Docker. A separate private Node.js worker runs in the Linux environment holding the LaTeX Git repository and the authenticated coding CLI. It uses Git, `latexmk`, the chosen TeX engine, `pdfinfo`, `pdftotext`, Python with PyMuPDF, and optionally `gdbus` for the folder button. Install the TeX packages and fonts your project requires. The selected CLI, Codex or Claude Code, must be installed and signed in with a subscription account under the worker's user; both are not required. Only Codex has been tested with a live account. Node 22 or later runs the host worker; Btalalos itself requires Node 24.

Install the worker's Python dependency in a dedicated environment:

```sh
python3 -m venv "$HOME/.local/share/dossier-worker-python"
"$HOME/.local/share/dossier-worker-python/bin/pip" install -r scripts/application-worker/requirements.txt
```

Create `~/.config/dossier-application-worker.env` with mode 600:

```dotenv
DOSSIER_WORKER_TOKEN=REPLACE_WITH_A_RANDOM_TOKEN_OF_AT_LEAST_32_CHARACTERS
# Optional starting folder for the repository picker:
DOSSIER_WORKER_REPOSITORY=/absolute/path/to/start-browsing
DOSSIER_WORKER_DATA_DIR=/absolute/path/to/private/dossier-worker-data
DOSSIER_WORKER_EXPORT_DIR=/absolute/path/to/application-folders
DOSSIER_WORKER_SCRIPT=/absolute/path/to/dossier/scripts/application-worker.mjs
DOSSIER_CODEX_BIN=/absolute/path/to/codex
DOSSIER_CLAUDE_BIN=/absolute/path/to/claude
DOSSIER_PYTHON_BIN=/home/YOUR_USER/.local/share/dossier-worker-python/bin/python
PATH=/directory/containing/node:/usr/local/bin:/usr/bin:/bin
```

Generate the token with `openssl rand -hex 32`. The repository is selected in Settings through an authenticated folder picker. `DOSSIER_WORKER_REPOSITORY` only sets its initial folder; it is not an allowlist. It may be omitted. The worker validates each selected Git repository root and rejects symbolic links in editable source paths. Choose private data and export directories separate from the repository and from Job Application Automation's managed worktrees.

Run in the foreground:

```sh
node --env-file="$HOME/.config/dossier-application-worker.env" scripts/application-worker.mjs
```

Or copy `scripts/dossier-application-worker.service` into `~/.config/systemd/user/`, then run:

```sh
systemctl --user daemon-reload
systemctl --user enable --now dossier-application-worker.service
```

Run one worker per data directory. Its default listener is `127.0.0.1:8788`; `DOSSIER_WORKER_PORT` changes the port. Run it inside the desktop user session for folder opening. The worker checks the selected CLI when requested; a missing Claude installation does not prevent Codex operations.

## Connect Btalalos

Set these deployment environment variables and recreate the app container:

```dotenv
DOSSIER_WORKER_URL=http://host.docker.internal:8788
DOSSIER_WORKER_TOKEN=THE_SAME_LOCAL_TOKEN
```

The URL above applies to the existing Docker Desktop on Linux setup. For Docker Engine on Linux or inside WSL2, follow the [host-network overlay instructions](installation.md#4-connect-containers-to-loopback-host-services) and use `DOSSIER_WORKER_URL=http://127.0.0.1:8788`. A hostname mapping alone cannot reach the worker's host-loopback listener. Do not expose the worker publicly or mount CLI credentials into the container. The existing Codex OpenAI-compatible bridge remains separate.

Build the Btalalos image from this branch. Apply Prisma migrations through the usual startup process. The additive migration keeps every existing application in native mode.

## Configure and use

1. Open **Settings → Job profiles and bundles** (also available under **Preparation**). Upload supporting PDFs and create named job profiles, such as PhD. Each profile contains exactly one CV and one cover letter, plus the selected supporting documents in the chosen order. Use the up/down controls to change that order.
2. Open **Settings → LaTeX project**. Select **Existing LaTeX project** as the default document mode. Click **Browse repositories** to open a folder picker for the worker computer. Open a Git repository root and click **Use this repository**. Select the CV and letter entrypoints and allowed editable files from the `.tex` lists, including nested folders. The picker reads the repository in place; it does not upload or copy it. Set the committed base reference, TeX engine, and final filename. Select the CLI, load its models, and choose a supported thinking effort. Select applicant-context PDFs explicitly. Add repository-relative read-only template/reference paths separately for PhD and Job. They are read from the base branch of the application's kind (**Base branches**), so they must be committed there. Selected LaTeX dependencies are copied verbatim into the isolated application branch; AI can edit only the authorized files. Save the project after validation.
3. **New application** now opens the LaTeX flow by default. Select a profile and the CLI/model for this run, paste the posting, and start preparation. The posting is saved before preparation starts. Native applications can select a package profile while retaining the existing analysis/editor flow.
4. Preparation automatically analyzes the posting, creates a `dossier-<application-id>` branch and isolated worktree, tailors authorized source files, compiles both PDFs, merges the package, exports it, and writes a local email draft. The original checkout is not switched or edited. Generated sources and the selected template dependencies are committed on the application branch after validation.
5. PhD applications tailor the CV and letter within the limits set in **Settings → Prompts → PhD → LaTeX preparation** (initially one CV page and two letter pages). Job applications retain the base CV unchanged, including its page count, and generate a one-page letter. Up to two additional content-shortening rounds are allowed. Continued overflow stops preparation before package publication and drafting. Native documents retain Btalalos's existing length settings.
6. Review PDFs, saved sources, diffs, and compiler logs. When a finished letter template was selected, the `template-diff` artifact compares it with the generated letter. Use revision instructions for a fresh AI preparation. Direct worktree edits are read when starting a fresh revision; unexpected changes during a run stop the affected step.
7. Edit or copy the recipient, subject, and body. Download the merged PDF or use the folder button. Gmail sending uses the reviewed package and requires explicit confirmation. Drafting never marks the application as sent.

Posting analysis also checks for submission instructions such as "apply here", "click here", and "apply online". Fetched postings retain their link destinations, including relative links resolved against the page URL. When pasting a posting, include the destination URLs; plain text such as "click here" cannot identify a hidden link.

The application page shows the quoted instructions and a **Continue application** link. A portal application without a recruiter email still produces the document package and skips email drafting. Open the link to continue submission yourself. Unverified email addresses or application URLs are discarded with a visible notice. If neither destination is available, preparation still finishes, the email recipient stays empty, and the page asks you to check the posting's instructions. Existing failed runs can be retried; start a fresh preparation to use the updated extraction prompt and current posting.

PyMuPDF combines the selected PDFs in profile order, preserving links and annotations. The worker invokes the Python executable selected by `DOSSIER_PYTHON_BIN` (default `python3`); there is no alternate merge engine.

The final filename starts as `BenHamouda_Dhia.pdf` and is configurable. The worker writes the current file plus `-v1`, `-v2`, and later archives under a branch-named folder for LaTeX applications, or `native-<application-id>` for native applications. Folder opening always occurs on the Linux host, including when browsing remotely. A desktop-session error does not prevent PDF download.

## Replacements, retries, and history

Replacing a supporting document creates a new version and retains its profile selections. Earlier packages keep their original bytes. Active document names are unique ignoring case and surrounding spaces. Remove a document from profiles and context before deleting it.

**Regenerate merged PDF** uses the previous package's CV and cover-letter PDFs with the current profile and supporting-document versions. It does not run AI or LaTeX. **Build document package** renders the current native documents. **Prepare with AI** starts a fresh LaTeX revision.

Preparation runs keep stage timestamps, durations, errors, attempts, and the exact LaTeX generation requests. Changing the CLI for one preparation does not change the project default. Retry reuses completed stages and the original snapshot. A fresh preparation uses current configuration and sources. Each run retains its repository choice. An application's existing worktree cannot be reused with another repository; create a new application when switching projects. Restarts mark unfinished runs as failed; they do not automatically replay work. The previous successful package remains downloadable after a later failure. For missing worktrees or conflicting Git branches, restore or reconcile host Git state before retrying.

## Backup and restore

New exports and nightly backups are ZIP archives containing `data.json` and the saved supporting PDFs, generated PDFs, source snapshots, diffs, and logs. JSON exports from earlier Dossier versions remain importable. Imports validate artifact checksums and safe filenames. The default archive import limit is 200 MiB; individual supporting PDFs are limited to 25 MiB. Configure the reverse proxy to allow these request sizes.

Deleting Btalalos records does not remove host Git branches, worktrees, exported folders, or worker receipts. Manage those host files separately, especially if you edited a worktree by hand.

Host CLI authentication, worker credentials, and the external Git repository are not included. Back up that repository separately. Restored PDFs can be downloaded immediately. Restored history cannot resume host operations; reconnect the worker and configure the project before preparing again.

## Validation

```sh
yarn test:application-worker
yarn vitest run --project db src/lib/preparation/service.db.test.ts
yarn lint
yarn typecheck
yarn build
```

Worker and preparation tests use fixture CLIs and temporary Git repositories, real TeX compilation, and an isolated test database. They do not consume coding-agent quota or send email.

See [the validation results](application-preparation-validation.md) for the tested scenarios and remaining deployment checks.

## Application types and form answers

Select PhD or Job when creating an application in either document mode. PhD retains CV and letter tailoring. Job retains the base CV and generates a letter. Both support posting analysis, requirements assessment, PDF packages, and email drafting.

For job applications, open Overview to save application form questions and answers. Each answer offers grammar-only correction, rewording, and a custom instruction. Review the result and select Save answers. The application type and saved answers are included in exports and backups.

## Separate workflow prompts and recruiter follow-up

In **Settings → Prompts**, choose **PhD** or **Job**, then the document mode. Existing customized instructions belong to PhD. Job CV, letter and email instructions have separate settings. Job CVs remain unchanged. Shared routing/browser/email automation instructions are labelled separately. Fresh preparation uses current prompts; retry keeps the original snapshot.

Once an application is sent, Overview shows **Company contacts**: what the research agent found about the employer and its people. Under **Follow up**:

- **LinkedIn note**: a connection note of at most 200 characters to copy. The app never posts on LinkedIn.
- **Letter for this employer**: for a LaTeX application, written in your LaTeX project from the base letter for its kind of job (**Settings → LaTeX project → Base branches**: PhD, job in Tunisia, remote job, on-site or hybrid job in the EU/EEA). Where no rule fits, pick the branch. Each version is a commit on the branch `dossier-<id>-followup`; **Refine letter** adds the next one. For a native application, the letter takes the cover letter's design. The letter you sent is never changed.
- **Follow-up email**: written to the address you choose, with the CV and the latest letter attached. **Send for review** puts it in Automation, where nothing is sent before you approve it.

See the [search and automation research](research/application-workflows-and-search.md) for the source comparison, retrieval measurements and implementation tickets.
