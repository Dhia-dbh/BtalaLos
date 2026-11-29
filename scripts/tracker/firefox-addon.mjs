import net from "node:net";
import { setTimeout as delay } from "node:timers/promises";

// Playwright's Firefox only loads signed add-ons from a profile, so the tracker
// is installed as a temporary add-on through Firefox's remote debugging
// protocol (length-prefixed JSON packets) once the browser is running.

/** Firefox preferences and arguments that open the debugger server on `port`. */
export function debuggerLaunch(port) {
  return {
    args: ["-start-debugger-server", String(port)],
    firefoxUserPrefs: {
      "devtools.debugger.remote-enabled": true,
      "devtools.debugger.prompt-connection": false,
      "devtools.chrome.enabled": true,
    },
  };
}

export function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function connect(port) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, "127.0.0.1");
    socket.once("connect", () => resolve(socket));
    socket.once("error", reject);
  });
}

/** Installs the unpacked add-on in `directory` into the Firefox listening on `port`. */
export async function installTemporaryAddon(port, directory, { timeoutMs = 10_000 } = {}) {
  const socket = await connect(port);
  let buffer = Buffer.alloc(0);
  const packets = [], waiting = [];
  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const colon = buffer.indexOf(":");
      if (colon < 0) break;
      const length = Number(buffer.subarray(0, colon).toString());
      if (buffer.length < colon + 1 + length) break;
      packets.push(JSON.parse(buffer.subarray(colon + 1, colon + 1 + length).toString()));
      buffer = buffer.subarray(colon + 1 + length);
      waiting.splice(0).forEach((wake) => wake());
    }
  });
  const send = (packet) => {
    const text = Buffer.from(JSON.stringify(packet));
    socket.write(`${text.length}:`);
    socket.write(text);
  };
  const next = async (matches) => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const index = packets.findIndex(matches);
      if (index >= 0) return packets.splice(index, 1)[0];
      if (Date.now() > deadline) throw new Error("Firefox did not answer the debugger request.");
      await Promise.race([new Promise((wake) => waiting.push(wake)), delay(200)]);
    }
  };
  try {
    await next((packet) => packet.applicationType);
    send({ to: "root", type: "getRoot" });
    const root = await next((packet) => packet.from === "root" && packet.addonsActor);
    send({ to: root.addonsActor, type: "installTemporaryAddon", addonPath: directory });
    const answer = await next((packet) => packet.from === root.addonsActor);
    if (answer.error || !answer.addon?.id) throw new Error(`Firefox refused the add-on: ${answer.message ?? answer.error ?? "no add-on id"}`);
    return answer.addon.id;
  } finally {
    socket.destroy();
  }
}

/**
 * Installs the add-on once Firefox answers on `port`. The debugger port opens
 * before Firefox finishes starting and answers nothing until then, so each
 * attempt is short and failed ones are repeated until `timeoutMs`.
 */
export async function installWhenReady(port, directory, { timeoutMs = 120_000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await installTemporaryAddon(port, directory, { timeoutMs: 3000 });
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await delay(500);
    }
  }
}
