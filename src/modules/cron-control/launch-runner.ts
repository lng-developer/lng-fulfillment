import { spawn as nodeSpawn } from "node:child_process";
import { join } from "node:path";

export async function launchTrackingRunner(directory: string, appDir: string, spawn: typeof nodeSpawn = nodeSpawn): Promise<void> {
  const child = spawn("/usr/bin/flock", ["-w", "240", join(directory, "tracking-cron.lock"), process.execPath, join(directory, "tracking-cron-runner.cjs")], {
    detached: true,
    stdio: "ignore",
    env: { ...process.env, TRACKING_CRON_CONTROL_DIR: directory, TRACKING_CRON_APP_DIR: appDir },
  });
  await new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("spawn", () => { child.unref(); resolve(); });
  });
}
