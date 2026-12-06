# Uploading changes safely (from a phone)

Uploading straight to `main` puts the change live on nova-copilot.vercel.app in about a minute. If a file is broken, the app is broken for everyone until it is fixed. Uploading to a **branch** first avoids that.

## Each time

1. Open the repo on GitHub. Tap **Add file**, then **Upload files**, and choose the files (keep the folders the same as in the repo: `src/`, `src/lib/`, `api/`, `desktop/`).
2. Under **Commit changes**, choose **Create a new branch for this commit and start a pull request**. Give it a short name such as `try-skills`. Tap **Propose changes**, then **Create pull request**.
3. Wait a minute or two on the pull request page:
   - **Check** runs the type-check, the tests and a full build. A green tick means the code is sound. A red cross means something is wrong, and you can tap it to see what.
   - **Vercel** adds a comment with a **Preview** link. It is a separate copy of the app with your change, on its own address. Open it and test there. The live site is not touched.
4. If it works, tap **Merge pull request**. Vercel then updates the live site.
   If not, tap **Close pull request**. The live site never changed.

## One-time setting (recommended)

Repo **Settings**, then **Branches**, then **Add branch protection rule** for `main`: tick **Require status checks to pass before merging** and pick **Check**. After that, a change that fails the checks cannot be merged by accident.

## Vercel

Nothing to change. Vercel builds every branch as a preview and only `main` goes live (Project Settings, Git, Production Branch should say `main`).
