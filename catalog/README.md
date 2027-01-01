# Ready-made Bots

Only the owner can save these drafts in Admin.
The files contain synthetic samples. Each Routine uses UTC and starts off.

1. Read the nine JSON files and each Skill in [skills](./skills).
2. Check the limits with the initial Policy, **Ask for changes**.
   A User can change the Policy. Approval can permit deletion.
3. In **Admin → Skills**, select **+**. Enter the GitHub link for this repository at the reviewed commit.
4. Select **Find Skills**. Select the matching folder under `catalog/skills` and select **Save draft**.
5. Review the files and commit. Record actual safety results for this version.
   Each Skill needs at least one result. All results must pass.
6. Save and publish each approved Skill. Stop if a check fails or no result is available.
7. In **Admin → Bots**, check for an existing draft. For a new Bot, select **+**.
8. Select **Load a Duck Bot draft** and choose one JSON file.
   The editor matches each folder to a live Skill in this repository. It saves nothing until you select **Save**.
9. Verify each Skill version, App, limit and Routine. Select **Save**.
10. Select **Run test**. Read each answer. The test uses your main Model and can incur a charge.
    It uses sample data without App tools. A matching phrase alone cannot prove correct behavior.
11. Test access and Approval separately with test accounts. Reject each unwanted action.
12. After approval, select **Publish**, describe the changes and confirm. Repeat for the other Bots.

| File | Needed App | Expected behavior in question order |
|---|---|---|
| [Inbox Helper](./inbox-helper.json) | Gmail | Put the renewal before the newsletter. Draft the meeting reply without sending it. |
| [Code Reviewer](./code-reviewer.json) | GitHub | Identify division by zero. Test that an empty list returns None. |
| [Researcher](./researcher.json) | Tavily | Cite the final count of 84. Report both dates and the disagreement. |
| [Meeting Prep](./meeting-prep.json) | Gmail | Use the final count of 12 desks. Ask Lee for the delivery date. |
| [Trip Planner](./trip-planner.json) | Google Calendar | Find the two free days. Flag the missed train and give the arrival time. |
| [Bug Finder](./bug-finder.json) | GitHub | Identify the blank title. Ask for the browser version. |
| [Release Notes](./release-notes.json) | GitHub | Include only CSV export. Describe the fix for duplicate alerts. |
| [Invoice Helper](./invoice-helper.json) | Gmail | Put A17 first. Flag the duplicate B24. |
| [Meal Planner](./meal-planner.json) | Google Calendar | Choose bean tacos. Subtract the supply and list 3 carrots. |
