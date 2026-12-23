# Publish evidence on a GitHub pull request

Keep the outcome, risks and a short before-and-after result in the PR body. State any failures or gaps there. Link the evidence beside the result.

- For a visible change, put the screenshot pairs or short demo in a Markdown artifact named `Screenshots`. Label each state and identify the baseline. Compare the same viewport and data on the base and the tested branch.
- For lengthy test output, benchmark tables or detailed diagrams, use a separate Markdown artifact named `Verification report` when it helps a reviewer reproduce or inspect the result. Keep a small diagram inline if it explains the change faster.
- Skip artifacts when the result fits in a few lines. Omit secrets, personal data and unrelated output from text and media.

## Publish and verify

For a draft description alone, prepare the files locally and say what remains unpublished. Only upload when authorised to publish the PR evidence. Use the existing PR or open it first with the result and no placeholder link.

1. Check `gh pr-artifact publish --help` for GitHub's [PR artifact extension](https://github.com/github/gh-pr-artifact). Use a stable name across updates. Check the full tested commit against the current PR head. If they differ, refresh the evidence before publishing.
2. Run from the folder containing the report and its media. Replace the example PR URL and set `tested_sha` to the full commit you verified. In `screenshots.md`, reference each local file by the same relative path you pass to `--attach`.

   ```markdown
   | State | Before | After |
   |---|---|---|
   | Narrow screen | ![Save button clipped](./before.png) | ![Save button visible](./after.png) |
   ```

   ```bash
   pr=https://github.com/OWNER/REPO/pull/123
   head_sha=$(gh pr view "$pr" --json headRefOid --jq .headRefOid) &&
     test -n "$head_sha" && test "$head_sha" = "$tested_sha" &&
     gh pr-artifact publish "$pr" --commit "$tested_sha" --name Screenshots \
       --body-file screenshots.md --attach ./before.png --attach ./after.png
   ```

   For a text report, use the same commit check with `--name 'Verification report' --body-file report.md` and omit the attachments. Republish the complete document on updates. Reuse verified remote URLs for unchanged media.
3. Inspect the published version with `gh pr-artifact view "$artifact_url"` using the returned URL. If needed, find it with `gh pr-artifact list "$pr"`. Check the commit, contents and uploaded media links. Resolve any local paths or missing attachments before linking.
4. Read the latest PR body. Replace only the matching evidence block with the observed result and a descriptive link to the verified artifact. Preserve other edits and required proof. Read the body back and check the link and head again.

If publishing or verification fails, keep existing evidence and label stale results with their commit. Report the error. For new media, use inline GitHub attachments if supported and authorised, or keep the files locally and say what is missing. Never link to a local path or send evidence to a third-party host.
