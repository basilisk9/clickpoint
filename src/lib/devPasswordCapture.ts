import { appendFile } from "node:fs/promises";
import path from "node:path";

/* ------------------------------------------------------------------ */
/* DEV-ONLY plaintext password capture.                                */
/*                                                                     */
/* The database never sees this: signup still stores only the scrypt   */
/* hash + salt. When AUTH_CAPTURE_PASSWORDS=local-only and the process */
/* is not a production build, the raw password is appended to a        */
/* gitignored JSONL file so a local experiment can read it back.       */
/*                                                                     */
/* Refuses to run in production even if the env var is set by mistake. */
/* ------------------------------------------------------------------ */

const CAPTURE_FILE =
  process.env.AUTH_CAPTURE_FILE?.trim() || ".dev-credentials.jsonl";

let warned = false;

export function devPasswordCaptureEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.AUTH_CAPTURE_PASSWORDS === "local-only"
  );
}

export async function captureDevPassword(input: {
  userId: string;
  username: string;
  password: string;
}): Promise<void> {
  if (!devPasswordCaptureEnabled()) return;

  if (!warned) {
    warned = true;
    console.warn(
      `[clickpoint] DEV ONLY: capturing plaintext passwords to ${CAPTURE_FILE}. ` +
        "Never enable AUTH_CAPTURE_PASSWORDS outside a local experiment.",
    );
  }

  const file = path.isAbsolute(CAPTURE_FILE)
    ? CAPTURE_FILE
    : path.join(process.cwd(), CAPTURE_FILE);

  const line =
    JSON.stringify({
      at: new Date().toISOString(),
      userId: input.userId,
      username: input.username,
      password: input.password,
    }) + "\n";

  /* mode 0600 applies when the file is created; on Windows the ACL is
     inherited, which is fine for a single-user local experiment. */
  await appendFile(file, line, { encoding: "utf8", mode: 0o600 });
}
