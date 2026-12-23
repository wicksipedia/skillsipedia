# Example reviews and inline comments

These examples use a fictional account picker. Adapt the wording to the evidence. The inline examples illustrate separate scenarios.

## Overall review

Please fix two account selection bugs and link one follow-up issue before merging.

### 🔴 Blocker

- **Severity: High.** Switching accounts in another tab disables the wrong account. Use the account ID from the failed request.
- **Severity: Medium.** The Back button leaves an eligible account disabled. Clear the rejection when the next access check succeeds.

### 🟠 Follow-up required

**Severity: Low.** Please link an issue before merging. The new picker and the legacy picker now maintain separate eligibility rules. Both give the correct result today. Moving the legacy picker to the shared check would expand this PR. An issue covering that migration and a test for consistent results is enough.

### 🟡 Nice to have

- Rename `result` to `accessResult` so readers can distinguish it from the account lookup. This can wait.

## Re-review after both fixes and a verified issue

**No blockers.** I confirmed that switching accounts and using Back both work after the fixes.

🟢 **Tracked follow-up** Issue #123 covers the legacy picker migration and the test for consistent results. This PR can merge before that work starts.

🟡 **Nice to have** The rename is optional.

## Reply when the author links the issue

🟢 **Tracked follow-up**

Thanks, #123 covers both the migration and the test. That clears my tracking concern.

## Inline suggestion on AccountPicker.tsx, line 84

🔴 **Blocker** · Severity: High

**Switching accounts in another tab disables the wrong account.**

The other tab changes `activeAccountId` while the request is in flight. Use the ID from the failed request.

```suggestion
const disabledAccountId = rejectedAccountId;
```

## Multi-file fix on useAccountAccess.ts, line 126

🔴 **Blocker** · Severity: Medium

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

🔴 **Blocker** · Severity: High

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

💡 **Suggestion**

Can we reuse `canSelectAccount()` here? It already performs these three checks and would keep both paths consistent.

## Scope question on session.go, line 93

💬 **Question**

**Should dashboard sign-out also end the editor session?**

This change ends both sessions. The acceptance criteria only mention dashboard sign-out.

If users should leave both sessions, can we update the acceptance criteria and add a test?
