# Publish ResearchFlow on GitHub

Use a **private repository** initially. The source is safe to upload, but your local ResearchFlow database, attachments, logs, build output, environment files and signing certificates are excluded by `.gitignore` and must remain private.

## Easiest Windows setup

1. Sign in to GitHub and create a new repository, for example `researchflow`.
2. Choose **Private**.
3. Do not add a README, `.gitignore` or licence on GitHub because this folder already contains them.
4. Copy the repository HTTPS address, such as `https://github.com/YOUR-NAME/researchflow.git`.
5. If Git has not been configured on this computer before, run these commands once, using the email connected to your GitHub account:

   ```bat
   git config --global user.name "Rifat Zaman Echo"
   git config --global user.email "YOUR_GITHUB_EMAIL"
   ```

6. Open this extracted source folder.
7. Run:

   ```bat
   Setup-GitHub.bat https://github.com/YOUR-NAME/researchflow.git
   ```

The script initializes Git, creates the `main` branch, commits the safe source files, connects the repository and pushes the first commit.

If Git asks you to sign in, complete the browser sign-in window. GitHub no longer accepts an account password directly from Git; use the browser credential flow or a personal access token.

## Manual commands

Run these commands inside the ResearchFlow source folder:

```bash
git init
git branch -M main
git add .
git status
git commit -m "Initial ResearchFlow 3.5.3 source"
git remote add origin https://github.com/YOUR-NAME/researchflow.git
git push -u origin main
```

Always inspect `git status` before committing. Files under `data`, `attachments`, `logs`, `release`, `node_modules`, `.env` and certificate/key formats must not appear.

## Build an installer on GitHub

Open the repository's **Actions** page and select **Build Windows Installer**, then choose **Run workflow**. When it completes, download `ResearchFlow-Windows-Installer` from the run's Artifacts section.

## Publish a versioned release

The tag must match the version in `package.json`. For version 3.5.3:

```bash
git tag -a v3.5.3 -m "ResearchFlow 3.5.3"
git push origin v3.5.3
```

GitHub Actions will test the source, build `ResearchFlow-Setup-3.5.3.exe`, create the GitHub release and attach the installer automatically.

The generated installer is not digitally signed unless you later configure a Windows code-signing certificate through encrypted GitHub secrets. Windows SmartScreen may therefore display an unknown-publisher warning even when the build succeeds.

## Upload future changes

```bash
git add .
git status
git commit -m "Describe the ResearchFlow change"
git push
```

For a new release, update the versions in the source, commit and push the change, then create and push the matching `vX.Y.Z` tag.

## Public repository warning

A public repository makes the entire application source visible. With no open-source licence, other people do not automatically receive permission to reuse it. Keep the repository private unless you deliberately choose and add a licence.
