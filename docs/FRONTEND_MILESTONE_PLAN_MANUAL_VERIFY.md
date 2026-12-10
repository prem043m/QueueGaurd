


## M2 — Organization Portal Core



To manually verify Milestone 2 (M2) end-to-end against your running backend, follow this step-by-step checklist.

1. Start the Frontend & Verify Environment

1. Make sure your backend services and API Gateway (http://localhost:8080) are running.
2. In your frontend/ directory, start the dev server:bash
npm run dev
Use code with caution.
3. Open the local URL (typically http://localhost:5173) in your browser and open DevTools (F12) -> Network tab so you can watch API responses (200/201 vs 403/409).

2. Verify Authentication & Organization Context

• Log in / Register: Sign in with a user account that has ORG_ADMIN privileges (or create a new organization during onboarding).
• Select Org: Confirm the Organization Selector populates and loads the Dashboard, showing the new quick links for Members, Business Queues, Queue Entries, and Operator Console.

3. Verify Member Management (ORG_ADMIN)

Navigate to Members:
1. List Members: Confirm your current user appears in the member list with the ORG_ADMIN role.
2. Self-Modification Guard: Verify that the role/status action buttons on your own row are disabled.
3. Add Member: Copy the UUID of a second registered user (from your database or a second browser/incognito registration) and use the Add Member flow to add them with QUEUE_MANAGER or INTERVIEWER role.
4. Update Role & Status: Change the new member's role or status, confirm the Confirmation Dialog appears, and verify the toast notification and updated list state.

4. Verify Business Queues & Lifecycle

Navigate to Business Queues:
1. Create Queue: Click Create Queue, fill in the name, type, and ordering policy, and submit. Confirm it appears in the list (typically in DRAFT or initial state).
2. Edit Queue: Update the queue's details and verify the changes persist.
3. Lifecycle Transitions: Click Open -> confirm in the dialog -> verify status changes to OPEN. Test Pause, Resume, and Close (leave a queue OPEN for the next steps).
4. Live Stats & State: Open the stats/current state panel on the queue and confirm GET .../stats and GET .../current return 200 OK without errors.

5. Verify Queue Entries & Registration

Navigate to Queue Entries (select your OPEN queue):
1. Self-Register: Register yourself into the queue and verify your entry appears in the plain-list view.
2. Register External / Member: Add an external participant (no user ID) or another member ID.
3. Entry Details & Position: Click an entry to open the detail/position modal and verify its live position renders.
4. Cancel Entry: Cancel one of the entries via the confirmation dialog and confirm its status updates to CANCELLED.
5. Pagination Controls: Verify Previous / Next buttons render cleanly without fabricated total counts.

6. Verify Operator Console & Idempotency

Navigate to Operator Console (select your OPEN queue with at least 2 active entries):
1. Call Next: Enter a Service Point (e.g., Desk 1), click Call Next, confirm the dialog, and verify an entry moves to called/assigned status.
2. Idempotency Check: In the Network tab, inspect the POST .../call-next request payload and confirm an idempotencyKey was sent.
3. Service Flow: Run Start -> Complete on the active entry.
4. Edge Flows: Call the next entry and test Skip, Requeue, or No-Show with confirmation dialogs.

7. Verify Role-Based Access Control (RBAC)

Log into an incognito window with a regular member (no ORG_ADMIN, QUEUE_MANAGER, or INTERVIEWER role):
• Confirm Members and Operator Console are hidden from navigation (or blocked if accessed via direct URL).
• Confirm they can view queues and self-register an entry, but cannot create/edit queues or register external participants.
Would you like me to:
• Provide curl commands to seed test users/data directly through the Gateway?
• Proceed with Milestone 3 (Recruitment and Interview Workflows) once you finish testing?


---


## M3 — Recruitment and Interview Workflows

Milestone 3 (M3) has been completed and reported. Here is a quick manual verification checklist to test the new recruitment, interview, and analytics flows in your browser once your backend services (auth-service, queue-management-service, and api-gateway) are running:

1. Placement Drives & Rounds (ORG_ADMIN / QUEUE_MANAGER)

• Drives (/drives): Create a new placement drive, edit its capacity, and transition its lifecycle (Publish -> Open -> Start).
• Interview Rounds (/rounds): Create 2+ sequential rounds under the drive (e.g., Technical Round 1, HR Round) and Open the first round.

2. Candidate Profile & Applications (Member Account)

• Profile (/profile): Log in as a candidate/member, fill out your candidate profile (POST /candidates/profiles), reload the page (GET /candidates/profiles/me), and test updating a field (PUT).
• Applications (/applications): Apply to the open placement drive and verify it appears under your applications.

3. Screening, Assignments & Evaluations (Manager + Interviewer)

• Application Screening (Manager): Review the submitted application, update eligibility, and Accept it into the drive. Register the candidate into Round 1.
• Assignments (/assignments): As a Manager, assign an INTERVIEWER user to Round 1. Log in as that INTERVIEWER and confirm the round/assignment appears under My Assignments.
• Evaluations (/evaluations) & Round Decisions (/rounds):
	• As the INTERVIEWER, submit an evaluation for the assigned candidate-round.
	• Verify that the INTERVIEWER can record Qualify / Hold / Disqualify, while Select (SELECTED) is restricted to ORG_ADMIN / QUEUE_MANAGER (allowedCandidateRoundDecisions).
	• As a Manager, Progress the qualified candidate to Round 2, then mark them Selected.

4. Organization Analytics (/analytics)

• Navigate to Analytics and verify that the Recharts dashboards (Overview, Drive Summary, Application Funnel, Departments, Interviewer Workload, and Round Progression) render the newly created drive and evaluation metrics without console errors.


---
The Queue dropdown is empty because you haven't created a Business Queue yet (or none exist in the current organization)—as the modal subtitle notes, every interview round must be linked to an existing business queue.

How to fix it

1. Close the Create Interview Round modal.
2. Go to Business Queues in the left navigation sidebar (from Milestone 2).
3. Click Create Queue and create a queue for this round (for example:
	• Name: Tech Round Queue
	• Type: INTERVIEW
	• Ordering Policy: FIFO or PRIORITY
)
4. (Recommended) Open the queue after creating it so it is ready to accept candidates.
5. Return to Interview Rounds, click Create Round, and your new queue will now appear in the Queue dropdown.

---

