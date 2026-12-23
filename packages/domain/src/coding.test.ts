import { describe, expect, it } from "vite-plus/test";
import { deletesData } from "./coding";

describe("deletesData", () => {
  it.each([
    "rm -rf dist",
    "rm file",
    "/bin/rm -r x",
    "cd app && rm x",
    "echo $(rm x)",
    "find . -name '*.log' -delete",
    "find . | xargs rm",
    "r\\m -rf x",
    "r''m x",
    'bash -c "rm -rf x"',
    "sudo rm x",
    "git rm a.ts",
    "git clean -fd",
    "git reset HEAD~1 --hard",
    "git -C app branch -D old",
    "git push origin main --force",
    "git push -f",
    "git push origin :old",
    "git checkout -- .",
    "git stash drop",
    "psql -c 'DROP TABLE users'",
    "sqlite3 a.db 'delete from users'",
    "kubectl delete pod x",
    "docker system prune",
    "python -c 'import shutil; shutil.rmtree(\"x\")'",
    "node -e 'fs.rmSync(\"x\")'",
    "npx rimraf dist",
    "rsync -a --delete a/ b/",
    "unlink a",
    "dd if=/dev/zero of=a",
  ])("asks for: %s", (command) => {
    expect(deletesData(command)).toBe(true);
  });

  it.each([
    "pnpm test",
    "ls -la",
    "docker run --rm node:22 node -v",
    "git status",
    "git push origin feature",
    "git checkout -b new",
    "git commit -m 'add form'",
    "npm run format",
    "cat src/farm.ts",
    "echo hi > out.txt",
    "grep -rn undeleted src",
  ])("does not ask for: %s", (command) => {
    expect(deletesData(command)).toBe(false);
  });
});
