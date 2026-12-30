import { createDaemonServer } from "../../dist/index.js";

const [cwd, token] = process.argv.slice(2);
if (!cwd || !token || !process.send) throw new Error("The graph process fixture needs a private workspace, token and IPC channel.");
const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: cwd, authToken: token });
await daemon.start();
const address = daemon.server.address();
if (!address || typeof address === "string") throw new Error("Expected a loopback listener.");
process.send({ port: address.port });
