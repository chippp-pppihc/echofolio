import { execFile } from "node:child_process";
import { APP_VERSION, startServer } from "../server/index.mjs";

const port = 8787;
const url = `http://127.0.0.1:${port}`;

async function isEchoFolioRunning() {
  try {
    const response = await fetch(`${url}/api/status`, {
      signal: AbortSignal.timeout(900)
    });
    if (!response.ok) return null;
    return response.json();
  } catch {
    return null;
  }
}

function openBrowser() {
  if (process.env.TINGYE_NO_BROWSER === "1") return;
  execFile(
    "cmd.exe",
    ["/d", "/c", "start", "", url],
    { windowsHide: true },
    (error) => {
      if (error) {
        console.log(`Open this address in your browser: ${url}`);
      }
    }
  );
}

const runningStatus = await isEchoFolioRunning();
if (runningStatus?.appVersion === APP_VERSION) {
  console.log(`EchoFolio is already running: ${url}`);
  openBrowser();
} else if (runningStatus) {
  console.error("An older EchoFolio service is still running.");
  console.error("Close the previous command window, then start EchoFolio again.");
  process.exitCode = 2;
} else {
  const server = startServer(port);
  server.once("listening", () => {
    console.log("Opening the browser...");
    openBrowser();
  });
  server.once("error", (error) => {
    if (error.code === "EADDRINUSE") {
      console.error(
        `Port ${port} is being used by another program. Close it and try again.`
      );
    } else {
      console.error(error);
    }
    process.exitCode = 1;
  });

  const close = () => {
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", close);
  process.on("SIGTERM", close);
}
