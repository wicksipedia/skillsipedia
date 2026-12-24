# Example reviews and inline comments

These examples use fictional links and commits. Replace them with verified permalinks. The first two inline comments belong to the overall review. The remaining scenarios stand alone.

## Overall review

**Request changes.** 1 High, 1 Medium, 1 Low. Fix both account selection bugs and track the legacy picker migration before merging.

### 🔴 Blocker

- **High · Correctness** · [AccountPicker.tsx:84](https://github.com/example/editor/blob/abc1234/src/AccountPicker.tsx#L84) — Switching accounts in another tab disables the wrong account.
- **Medium · Correctness** · [Back button discussion](https://github.com/example/editor/pull/42#discussion_r123456) — An eligible account stays disabled after a successful access check.

### 🟠 Follow-up required

- **Low · Maintainability** · [LegacyPicker.tsx:52](https://github.com/example/editor/blob/abc1234/src/LegacyPicker.tsx#L52) — Both pickers implement the same eligibility rules separately. Migrating the legacy picker would expand this PR.

### 🟡 Nice to have

- **Maintainability** · [AccountPicker.tsx:63](https://github.com/example/editor/blob/abc1234/src/AccountPicker.tsx#L63) — Rename `result` to `accessResult` to distinguish it from the account lookup.

### Verification

- **Reproduced.** The two-tab component test disabled account B after the API refused account A.
- **Confirmed by inspection.** The Back handler keeps the old rejection after a successful check. Both pickers currently apply the same rules.

### Verification gaps

- **Unverified.** The test environment had no hosted sign-in callback. I could only check the picker after sign-in with a simulated callback.

### Ready to merge when

- [ ] Only the account that received the refusal becomes disabled in the two-tab test.
- [ ] Returning with Back enables the account after a successful access check.
- [ ] Both pickers use the shared check and pass a consistency test, or you link an issue covering both tasks.

## Re-review after both fixes and a verified issue

**No blockers.** Both regression tests now pass. The rename is optional.

🟢 **Tracked follow-up** · **Maintainability** · [Issue #123](https://github.com/example/editor/issues/123) covers the legacy picker migration and the consistency test. This PR can merge before that work starts.

🟡 **Nice to have** · **Maintainability** · [AccountPicker.tsx:63](https://github.com/example/editor/blob/def5678/src/AccountPicker.tsx#L63) — The rename to `accessResult` can wait.

### Verification

The two-tab test disabled only account A. The Back test enabled the account after the access check passed.

### Verification gaps

The tests still use a simulated callback. I could not verify hosted sign-in.

## Reply when the author links the issue

🟢 **Tracked follow-up** · **Maintainability**

Thanks, [#123](https://github.com/example/editor/issues/123) covers the migration and the test. That clears the tracking requirement.

## Incomplete review

**Review incomplete.** I need the hosted callback result to assess the sign-in change.

### Verification gaps

💬 **Question** · **Correctness** · **Unverified**

The test environment skips the identity provider. Can you confirm that a user who cancels sign-in returns to the picker without starting an editor session?

### Ready to merge when

- [ ] A hosted sign-in check confirms that cancellation leaves the editor signed out.

## Inline suggestion on AccountPicker.tsx, line 84

🔴 **Blocker** · High · Correctness · Reproduced

**Switching accounts in another tab disables the wrong account.**

The other tab changes `activeAccountId` while the request is in flight. Use the ID from the failed request.

```suggestion
const disabledAccountId = rejectedAccountId;
```

## Multi-file fix on useAccountAccess.ts, line 126

🔴 **Blocker** · Medium · Correctness · Confirmed by inspection

**The Back button leaves an eligible account disabled.**

1. Select an account without access.
2. Grant it access in another tab.
3. Use Back to return to the picker.

The access check succeeds, but the picker still shows the previous rejection.

**Suggested fix**

- `useAccountAccess.ts` — Clear the previous rejection when the access check succeeds.
- `AccountPicker.tsx` — Use the latest access result.
- `AccountPicker.test.tsx` — Add a regression test for this sequence.

## Race condition on useAccountAccess.ts, line 147

🔴 **Blocker** · High · Reliability · Confirmed by inspection

**A late response for account A can disable account B.**

Both requests update the same state. The last response wins, even if the user has switched accounts.

```mermaid
sequenceDiagram
    participant U as User
    participant P as Account picker
    participant A as API
    U->>P: Select account A
    P->>A: Check access for A
    U->>P: Select account B
    P->>A: Check access for B
    A-->>P: B has access
    Note over P: Enable account B
    A-->>P: A has no access
    Note over P: The picker disables B by mistake
```

Ignore responses for earlier selections or cancel the previous request when the user selects another account.

## Optional suggestion on AccountPicker.tsx, line 212

💡 **Suggestion** · Maintainability

Can we reuse `canSelectAccount()` here? It already performs these three checks and would keep both paths consistent.

## Scope question on session.go, line 93

💬 **Question** · Scope

**Should dashboard sign-out also end the editor session?**

This change ends both sessions. The acceptance criteria only mention dashboard sign-out.

If users should leave both sessions, can we update the acceptance criteria and add a test?

## Overall feedback on an account switch demo

💡 **Suggestion** · UX

At [00:24 in the demo](https://github.com/example/editor/pull/42#issuecomment-123456), the account picker closes and the invitation still says "Accept". People with two accounts have to reopen the picker to check which account will join. Could the button say "Accept as alex@example.com"?
