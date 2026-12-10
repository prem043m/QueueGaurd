Here is your complete, end-to-end guide to using the **QueueGuard Frontend**, from registering your first user all the way to running queues, interviews, and platform operations — plus an exact breakdown of **every single item in the left sidebar**.

---

## Part 1: Complete Step-by-Step Workflow (Start to Finish)

### Step 1: Register or Sign In
1. Open **[http://localhost:5173](http://localhost:5173)**. You will land on **Sign in** (`/login`).
2. Click **Create account** (`/register`) and enter:
   - **Display name** (2–120 chars)
   - **Email**
   - **Password** (8–128 chars)
3. Click **Create account**.
   - *Important:* Your JWT is kept **in memory only** for security. If you refresh the browser tab (`F5`), you will be signed out and asked to sign in again.

---

### Step 2: Create or Join an Organization (Tenant Onboarding)
Right after registering, you have **no organization memberships**, so most of the left sidebar is hidden until you join or create an organization.
1. You are redirected to **Organizations** (`/organizations`).
2. You have two choices:
   - **Option A — Create a new organization:** Fill in **Organization name** (e.g., `Acme Placement Cell`) and **Organization type** (e.g., `UNIVERSITY`) on the right card, then click **Create & Enter Organization**. You automatically become **`ORG_ADMIN`** of that organization.
   - **Option B — Join an existing organization:** Copy your numeric **User ID** shown at the top of the **Organizations** or **Dashboard** page and give it to an existing `ORG_ADMIN`, who adds you in **Members**.
3. Once you have an organization selected in the top-right **Org:** dropdown, the full role-aware left sidebar unlocks.

---

### Step 3: Add Team Members & Assign Roles (`ORG_ADMIN`)
1. Click **Members** in the left panel.
2. Under **Add Member by User ID**, paste the user's numeric **User ID**, check one or more roles:
   - `ORG_ADMIN` — Full organization control (members, queues, drives, rounds, analytics).
   - `QUEUE_MANAGER` — Manages queues, placement drives, rounds, applications, assignments, and analytics.
   - `INTERVIEWER` — Operates queues (`Operator Console`), evaluates assigned interview rounds, and records `QUALIFIED` / `DISQUALIFIED` / `HOLD`.
   - `MEMBER` — Candidate / normal user (creates candidate profile, applies to drives, self-registers into queues).
3. Click **Add Member**. You can also edit roles or change status (`ACTIVE` / `SUSPENDED` / `INACTIVE`) for other members (administrators cannot modify their own membership).

---

### Step 4: Run a Live Queue Workflow
1. **Create & Open a Queue (`ORG_ADMIN` or `QUEUE_MANAGER`):**
   - Go to **Business Queues** → click **Create Queue** (give it a Name, unique Code like `PLC-01`, Type like `COUNTER`, Ordering Policy `FIFO` or `PRIORITY_FIFO`).
   - New queues start in `DRAFT`. Click **Open** (and confirm in the dialog) so it accepts entries.
2. **Join / Register into the Queue:**
   - Go to **Queue Entries** → click **Register Entry**.
   - A `MEMBER` can register **themselves**; an `ORG_ADMIN` or `QUEUE_MANAGER` can register themselves, another member by User ID, or an external participant.
   - A token number (e.g., `PLC-01-001`) is issued. Click **Details** on any row to see live **Position**, **Entries Ahead**, and **Total Waiting**.
3. **Process the Queue (`ORG_ADMIN`, `QUEUE_MANAGER`, or `INTERVIEWER`):**
   - Go to **Operator Console**.
   - Select the queue, set your **Service Point** (e.g., `Counter-1`), and click **Call Next** (uses an idempotency key to prevent duplicate calls).
   - Once called (`CALLED`), click **Start** → (`IN_SERVICE`) → **Complete** (or **No-Show** / **Skip** / **Requeue**).

---

### Step 5: Run a Full Recruitment / Placement Drive Workflow
1. **Create & Open a Placement Drive (`ORG_ADMIN` / `QUEUE_MANAGER`):**
   - Go to **Placement Drives** → **Create Drive** (set name and registration capacity).
   - Transition it step by step: **Publish** → **Open Registration** (`REGISTRATION_OPEN`).
2. **Candidate Creates Profile & Applies (`MEMBER`):**
   - A `MEMBER` goes to **My Profile** and saves their candidate profile (name, email, department, CGPA, skills, etc.).
   - Then goes to **Applications** (or clicks **Apply** on an open drive) to submit an application.
3. **Manager Reviews & Accepts Applications (`ORG_ADMIN` / `QUEUE_MANAGER`):**
   - In **Applications**, select the drive → click **Eligibility** (`ELIGIBLE`) → click **Accept**.
4. **Create Interview Rounds & Assign Interviewers (`ORG_ADMIN` / `QUEUE_MANAGER`):**
   - Go to **Interview Rounds** → **Create Round** (link it to an existing Business Queue, set round number, type, schedule, and criteria) → click **Open**.
   - Register accepted applications into the round using the **Register accepted app** dropdown.
   - Go to **Assignments** → assign an organization member who holds the `INTERVIEWER` role to that round.
5. **Conduct Interview & Submit Evaluation (`INTERVIEWER`):**
   - The candidate's queue entry for that round is completed in **Operator Console**.
   - The assigned `INTERVIEWER` goes to **Evaluations** → selects their assigned round & candidate round → enters scores (0–100), recommendation (`RECOMMEND` / `HOLD` / `DO_NOT_RECOMMEND`), and feedback → **Submit Evaluation**.
   - In **Interview Rounds**, the `INTERVIEWER` can record **Qualify**, **Disqualify**, or **Hold** (only `ORG_ADMIN` / `QUEUE_MANAGER` can record **Select** / `SELECTED` or **Progress** a `QUALIFIED` candidate to the next round).
6. **View Organization Analytics (`ORG_ADMIN` / `QUEUE_MANAGER`):**
   - Go to **Analytics** to see KPIs, Application Funnel, Round Progression, Department Breakdown, and Interviewer Workload charts.

---

## Part 2: What Every Option in the Left Panel Does

### A. Organization Portal (Always Visible / Role-Adaptive)

| Left Panel Item | Who Sees It | What It Does |
|---|---|---|
| **Dashboard** | Everyone logged in | Your home screen: shows your User ID, active organization, active roles, and quick-launch cards. Includes **drag-and-drop & resizable cards** (with keyboard Move/Expand buttons) saved per user. |
| **Organizations** | Everyone logged in | Lists all organizations you belong to, lets you switch the active organization, displays your numeric User ID, and lets you create a new organization. |
| **Members** | `ORG_ADMIN` only | Lists org members, adds new members by **pasting their numeric User ID**, and updates member roles/status (with confirmation dialogs). |
| **Business Queues** | All active org members *(manage actions: `ORG_ADMIN`, `QUEUE_MANAGER`)* | Lists tenant business queues, creates/edits queues, runs lifecycle actions (**Open / Pause / Resume / Close**), and shows live stats (`waiting`, `inService`, `called`, `completed`). |
| **Queue Entries** | All active org members | Displays the waiting list for a queue, lets members self-register (or managers register others/external guests), inspects live queue position, and cancels entries. |
| **Operator Console** | `ORG_ADMIN`, `QUEUE_MANAGER`, `INTERVIEWER` | Station screen for operators: **Call Next**, **Start**, **Complete**, **No-Show**, **Skip**, and **Requeue** with Service Point & Idempotency Key controls. |
| **Placement Drives** | `ORG_ADMIN`, `QUEUE_MANAGER`, `MEMBER` | Lists recruitment drives. Managers create/edit/update capacity and run lifecycle transitions (`Publish` → `Open` → `Close` → `Start` → `Complete` / `Cancel`). Members see open drives to apply. |
| **Applications** | `ORG_ADMIN`, `QUEUE_MANAGER`, `MEMBER` | Members apply to open drives, track their applications, and withdraw. Managers inspect candidate profiles, set eligibility (`ELIGIBLE`/`INELIGIBLE`), and **Accept / Reject** applications. |
| **Interview Rounds** | All active org members *(assignment-scoped for `INTERVIEWER`)* | Managers create/open/pause/close rounds, register accepted candidates, and record decisions (`Qualify`, `Disqualify`, `Select`, `Hold`, `Progress`). Interviewers see only their assigned rounds and cannot `Select`. |
| **Assignments** | `ORG_ADMIN`, `QUEUE_MANAGER`, `INTERVIEWER` | Managers assign `INTERVIEWER` users to rounds and change assignment status (`ASSIGNED` / `ACTIVE` / `RELEASED`). Interviewers view **My Assignments**. |
| **Evaluations** | `ORG_ADMIN`, `QUEUE_MANAGER`, `INTERVIEWER` | Interviewers with active assignments submit structured scorecards (Technical, Communication, Problem Solving, Overall, Recommendation, Feedback) and view **My Submitted Evaluations**. Managers inspect evaluations per candidate round. |
| **Analytics** | `ORG_ADMIN`, `QUEUE_MANAGER` | Organization-level QMS analytics charts (Overview KPIs, Application Funnel, Round Progression, Department Breakdown, Interviewer Workload) with date-range filters. |
| **My Profile** | `MEMBER` only | Create and update your Candidate Profile (student name, registration no., phone, department, graduation year, CGPA, resume link, skills) required before applying to drives. |
| **Monitoring** | Everyone logged in *(Prometheus proxy requires `PLATFORM_ADMIN`)* | Shows Monitor Service health matrix for all 7 microservices, system load score, P95 latency, the allowlisted **Prometheus Metrics Proxy** chart, and protected **Grafana Dashboard** links. |
| **Microservices** | Everyone logged in | Interactive catalogue of all 7 backend microservices showing each service's health status, Gateway routes, associated metrics, and current security/API notes. |

---

### B. Platform Operations Section (Visible ONLY to `PLATFORM_ADMIN`)

If you sign in with the server-bootstrapped `PLATFORM_ADMIN` account, a second **Platform Operations** section appears at the bottom of the left sidebar:

| Left Panel Item | What It Does |
|---|---|
| **System Overview** | High-level platform summary: how many of the 7 microservices are `UP`, Worker `RUNNING`/`PAUSED` status, active IP ban count, and quick links to global directories. |
| **Global Organizations** | Searchable, sortable table of **all organizations across the entire platform** (not just yours). |
| **Global Users** | Searchable, sortable table of **all registered user accounts** across the platform, showing each user's `platformRole` (`USER` vs `PLATFORM_ADMIN`). |
| **Workers** | Inspects `worker-service` live stats (`inFlight`, `availablePermits`, `processedOk`, `processedFail`, `uptimeMs`) and lets you **Pause** or **Resume** background job processing. |
| **Rate Limiting** | Displays `rate-limit-service` adaptive EWMA state (`loadScore`, `multiplier`, `effectiveLimitPerSec`), lists active IP bans, and lets you **Ban IP** (with duration & reason) or **Unban IP**. |
| **Audit Logs** | Read-only viewer of `api-gateway` security audit records (`DENIED_AUTH`, `429`, etc.) with IP filtering. |
| **API Catalogue** | Reference view of all verified Gateway-routed endpoints across the 7 services and their required authorization. |