# MetroPulse NYC 🚇
> A real-time transit tracker, community incident board, and commuter safety network for New York City riders.

---

## 📌 Project Overview

Every day, millions of New Yorkers rely on the MTA subway system, yet riders constantly navigate two major pain points: **disconnected transit data** and **commuter safety concerns**. 

While general mapping platforms provide static schedules, they often fail to capture real-time delays, platform-level conditions, or sudden infrastructure failures as they happen. Simultaneously, late-night riders, students, and solo commuters frequently experience safety anxiety when waiting on empty platforms or navigating transit corridors alone.

**MetroPulse NYC** is a civic transit monitor and community safety web application engineered to make urban commuting more predictable, transparent, and secure. 

The platform bridges real-time infrastructure feeds with grassroots rider reports:
* **Live Transit Intelligence:** Ingests official MTA data to give riders direct access to live train arrivals, line disruptions, and station alerts.
* **Crowdsourced Incident Feed:** Functions as a localized "Citizen for Transit," empowering commuters to report and verify real-time platform conditions, hazards, delays, and equipment outages.
* **SafeCommute Coordination:** Signed-in riders can coordinate station-to-station meetups, join a commute group, and chat with their fellow riders.

By uniting operational transit feeds with community-driven collaboration, MetroPulse transforms passive transit navigation into an active, connected civic network.

---

## 🚀 Core Features

### 1. Live Transit Arrival & Station Monitor

* Ingests real-time MTA GTFS feeds to display live countdown clocks and upcoming train arrival times for stations across the network, auto-refreshed every 30 seconds.
* MTA service alerts on each station page with severity levels (Major, Delays, Planned work, Info), scoped to the station or to the whole line, including alerts on transfer lines at the same hub.
* Features an interactive map where multi-line hubs are merged into one stop, popups flag lines with active alerts, and a search bar finds stations by name, by address or landmark, or by the rider's current location.

### 2. User Accounts & Commute Profiles
* Secure account registration and authentication with email and password.
* Personalized commuter dashboards where users can bookmark frequent stops, save daily travel routes, and configure route-specific alert notifications.
* User profile badging to establish community trust and accountability across interaction boards.

### 3. "SafeCommute" Travel Coordination Hub
* Signed-in riders publish and join station-to-station trips on a selected subway line.
* Riders browse trip status, search by station, and coordinate meetups in a members-only group chat.
* After a completed trip, riders can rate their companions. These ratings contribute to profile trust scores and the **Safe Companion** badge.

### 4. Live Station Incident & Hazard Feed
* A community reporting system allowing riders to post immediate updates regarding platform conditions, unexpected delays, broken turnstiles, or safety concerns.
* Structured categorization tags (e.g., *Late Train*, *Station Hazard*, *Elevator Out of Service*, *Safety Alert*) for fast scanning.
* Community verification and upvoting system so fellow riders can vouch for active reports and confirm when an issue has cleared.

### 5. Profile Badges & Community Trust
* Every rider has a 0–100 trust score, built from reporting activity, post-trip ratings, and account age. The score places them in a tier (*New*, *Regular*, *Trusted*, *Community Pillar*) that appears on their profile and next to their reports. Scores are calculated on the server, so they can't be faked from the browser.
* **First Report:** Earned by submitting a first station incident report.
* **Reliable Reporter:** Earned after submitting 5 or more incident reports.
* **Helpful Voice:** Earned when a rider's reports receive 10 or more upvotes from other riders. Riders can't upvote their own reports.
* **Safe Companion:** Earned after receiving 3 or more post-trip ratings from SafeCommute companions, all of them positive.
* **Veteran Rider:** Earned once an account is 90 or more days old.

---
## Expanded Details on Features
### 1. Live Transit Arrival & Station Monitor
All live data in this feature is fetched in the browser straight from public MTA and NYC open-data APIs (no API key needed). The backend supplies the station list and line shapes.

- **Live Arrival Boards** (`/stations/:stationId`)
  - Each station page decodes the MTA's GTFS-Realtime feed for its lines and lists upcoming trains for each direction.
  - Each arrival shows the line bullet in its official color, the train's destination, and minutes to arrival.
  - Polls every 30 seconds to stay in sync with real train positions, with a manual refresh button and an "Updated" timestamp so riders always know how fresh the data is.
- **Station Complexes (Merged Multi-Line Stations)**
  - The MTA lists transfer hubs as several separate stops (e.g. Atlantic Av–Barclays Ctr has three). The map groups stops by their MTA complex ID into a single dot that lists every line at the hub.
  - Clicking a hub opens a line picker. Each line links to the platform where it stops and the station page has a line switcher to jump between lines without returning to the map.
- **Service Alerts with Severity Levels**
  - Pulls the MTA's GTFS-Realtime service alerts and shows only those affecting the station being viewed.
  - Each alert gets a severity level from the MTA's alert type, shown as a colored label on the card:
    - **Major** (red): suspensions and severe delays
    - **Delays** (amber): delays, reduced service, reroutes and skipped stops
    - **Planned work** (blue): scheduled maintenance and weekend service changes
    - **Info** (gray): boarding changes, station notices and extra service
  - A split label on each card shows the alert's scope: **This station** (indigo) for alerts naming the station's platforms, or **Line-wide** (teal) for alerts covering a whole line.
  - At hubs, a separate "Transferring? Other lines here" section lists alerts for the other lines at the complex, so riders can check a transfer before they make it.
  - Alert text replaces MTA route codes like `[A]` with colored line bullets.
- **Interactive Transit Map**
  - A Leaflet map of every station and subway line in official MTA colors, with accessibility info for each stop.
  - Station popups flag lines with active alerts (refreshed every minute) and show up to three alert headlines before linking to the full station page.
- **Map Search**
  - **Stations by name:** instant, offline matching that understands MTA abbreviations.
  - **Addresses and landmarks:** geocoded with the free NYC Planning Labs geocoder. A pin drops on the map along with the three nearest stations, their lines, distance and estimated walking time.
  - **Near me:** uses the browser's location to list the closest stations.
  - **Your commute:** signed-in riders see their saved Home and Work stations before they start typing.
- **Map Controls**
  - The floating menu can be dragged anywhere and minimized to a small button when it covers the map.

### 2. User Accounts & Commute Profiles
- **Secure Registration & Authentication:**
  - Supports email and password signup.
- **Personalized Commuter Dashboard**
  - Bookmarked MTA Stations
  - Saved Routes
  - Route Notifications
- **Route-Specific Alert Subscriptions**
  - Only receive notifications for the MTA routes the user subscribes to.
- **Profile Badging & Community Trust**
  - Users accumulate good credit based on how other users rated traveling with them
  - The shared travel feature is oriented towards women traveling with women. 
- **Data Ownership & Privacy**
  - Users can delete saved routes
  - Users can edit saved routes
  - Users can control Profile Visibility 

### 3. "SafeCommute" Travel Coordination Hub

- **Access and navigation:** Sign in and open **SafeCommute** in the movable map menu. The **Trips** and **Chats** tabs share the overlay, which can be moved, resized, or minimized while the map stays underneath.
- **Plan a trip:** Pick a subway line, two different stations served by that line, and a future meetup window. Changing the line clears both station choices. The API checks the stations and times, and the creator automatically joins the group. The form uses the device’s time zone and trip cards display New York time.
- **Browse trips:** Cards show the line, route, meetup window, status, creator, and rider list. Select **Upcoming**, **Meeting now**, **Completed**, or **Cancelled**. Combine the train line filter with **Search Trips**, which matches departure and destination station names or IDs, and **My trips**, which includes trips you created or joined. Use **Refresh trips** for an immediate update or let the feed refresh every 15 seconds.
- **Manage the group:** Signed-in riders can join or leave upcoming trips and trips that are meeting now. Creators can edit upcoming trips while keeping their riders, or cancel an upcoming or meeting-now trip after confirming. Leaving also asks for confirmation. The final rider sees a separate warning, and confirming their departure cancels the trip automatically. Manual cancellation keeps the roster. Completed and cancelled trips stay visible in their respective tabs.
- **Group chat:** **Chats** shows upcoming and meeting-now trips you’ve joined as selectable cards. **Search Chats** matches stations, train lines, status, creators, and rider names. Select a card to open its conversation. Later joiners can read the earlier messages, and the open chat refreshes every five seconds. Messages are plain text, up to 1,000 characters. Leaving revokes chat access, and completed or cancelled trips leave the Chats tab.
- **Post-trip ratings:** On a completed trip, riders can give each companion a thumbs-up or thumbs-down and update their choice. Only participants can rate one another, with one rating per companion per trip. Received ratings contribute to the profile trust score. The **Safe Companion** badge requires at least three received ratings, all positive.

See the [SafeCommute setup guide](backend/SAFE_COMMUTE.md) for database setup. The setup script provisions trips, memberships, messages, and ratings.

The original roadmap also proposed route-overlap matching, recurring groups and invites, trip visibility controls, location and ETA sharing, trusted-contact check-ins, verification tiers, safety alerts, rider blocking and reporting, marked waiting spots, and push notifications.

### 4. Live Station Incident & Hazard Feed
**Overview:** A crowdsourced transit monitoring system that enables verified commuters to report, filter, and track hyper-local platform conditions, accessibility outages, and route disruptions in real time.
**Core Functionality:**
- **Contextual Scoping & Structured Tagging:** When creating a report, users must select a preset category tag along with a custom title and descriptive note:
  - Station-Level Tags (e.g., Elevator/Escalator Outage, Broken Turnstile, Platform Hazard): Mapped directly to a specific station ID and surfaced exclusively on that station and routes arriving/departing from that station.
  - Line-Level Tags (e.g., Unscheduled Delay, Severe Overcrowding): Mapped to a subway line and travel direction (e.g., Uptown vs. Downtown) and broadcast across all stations along that corridor.
- **Community Verification & Flat Update Threads:**
  - Commuters can upvote or downvote reports to validate accuracy; reaching a net-negative threshold (e.g., -5) automatically flags and hides false reports or spam.
  - A dedicated "All Clear / Resolved" community button allows riders to signal that an issue has cleared ahead of schedule. Enough users agreeing will see the comment soft-archived.
  - Each report features a flat chronological comment thread, allowing riders to post brief real-time updates (e.g., "MTA crew arrived," "Train moving again") without branching comment trees.
- **Search, Sorting & Feed Discovery:**
  - Users can filter incident feeds by category tags (e.g., Accessibility Only vs. Delays).
  - Active feeds support switching between Most Recent and Most Helpful (ranked by net score).
- **Three-Stage Data Lifecycle & Archiving:**
  - Active (0–90 minutes): Prominently displayed as comments that are still viable/useful. (Some specific tags like elevator outages will have an extended active window as would take longer to resolve).
  - Soft-Archived (90 minutes to 24 hours): Flagged as inactive and tucked into a collapsed "View Past / Resolved Reports" drawer so riders can inspect recent comments without cluttering the active board.
  - Hard Purged (24+ hours): Automatically cleared from the active database to maintain database performance and eliminate obsolete data.

### 5. Profile Badges & Community Trust

- **Where it appears:** Every profile, including the public profiles other riders can open, shows the rider's trust tier, score, progress toward the next tier, and badge collection. Badges the rider hasn't earned yet appear greyed out. Each report in the incident feed shows its author's current tier next to their name.
- **Trust score (0–100):** The score adds up three categories:
  - **Trip ratings (up to 45):** Based on the share of positive post-trip ratings. Its weight grows with the number of ratings received and reaches full weight at 10 ratings, so one early rating can't decide the score.
  - **Reporting (up to 35):** 3 points per incident report submitted and 1 point per upvote received.
  - **Account age (up to 20):** Grows steadily over an account's first 60 days.
- **Tiers:** *New* (0+), *Regular* (25+), *Trusted* (50+), and *Community Pillar* (75+).
- **Badges:**
  - **First Report:** Submit a first incident report.
  - **Reliable Reporter:** Submit 5 or more incident reports.
  - **Helpful Voice:** Receive 10 or more upvotes on your reports.
  - **Safe Companion:** Receive 3 or more post-trip ratings, all positive.
  - **Veteran Rider:** Keep an account for 90 or more days.
- **Integrity:** The server calculates scores and tiers from database records, so the browser can't change them. Each rider can upvote a report once and can't upvote their own. Only riders who shared a trip can rate each other, and nobody can rate themselves. Reports leave the live feed after 24 hours but still count toward their author's badges.
- **Privacy:** Public profiles show only a rider's display name, avatar, join date, tier, and badges. Email, real name, and home and work stations stay private. The stats endpoint returns only counts.
- **Demo data:** Thresholds are set for a class-scale demo with a handful of accounts. To give a dedicated demo account a full history (reports, upvotes, completed trips, and ratings), run `python -m app.scripts.seed_demo --email <demo account email>` from `backend/`. Add `--reset` to remove the seeded data.

The original design also proposed phone, ID, and school or work email verification badges, plus score penalties for upheld safety reports. These were left out because they require paid verification services or a moderation system.


## 🛠️ Architecture & Tech Stack

This project is built as a decoupled **Single Page Application (SPA)** with **Client-Side Rendering (CSR)**, splitting UI presentation from backend service logic:

* **Client-Side Frontend:**
  * **Framework:** React.js + TypeScript (via Vite)
  * **Deployment/Hosting:** Vercel

* **Backend REST API:**
  * **Framework:** Python (FastAPI)
  * **Deployment/Hosting:** Render

* **Database, Auth & Storage (Supabase):**
  * **Database:** Cloud PostgreSQL
  * **Auth:** Supabase Auth (email and password); the backend verifies Supabase tokens
  * **Storage:** Supabase Storage for profile avatars

* **External data:**
  * MTA GTFS-Realtime arrival and alert feeds, NY Open Data (stations, lines, direction labels), and the NYC Planning Labs geocoder

---

## 💻 Local Development Setup

Follow these steps to run both the frontend and backend locally on your machine.

### Prerequisites
* **Node.js** (v18+ recommended) & `npm`
* **Python** (v3.10+ recommended)
* **Git**

---

### 1. Backend Setup (FastAPI)

1. Open a terminal and navigate to the backend directory:
   ```bash
   cd backend
   ```

2. Create and activate a Python virtual environment:
   * **Windows (PowerShell):**
     ```powershell
     python -m venv venv
     .\venv\Scripts\Activate.ps1
     ```
   * **Windows (CMD):**
     ```cmd
     python -m venv venv
     .\venv\Scripts\activate.bat
     ```
   * **macOS / Linux:**
     ```bash
     python3 -m venv venv
     source venv/bin/activate
     ```

3. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```

4. Create your local `.env` file from the example:
   * **Windows:**
     ```powershell
     copy .env.example .env
     ```
   * **macOS / Linux:**
     ```bash
     cp .env.example .env
     ```
   *(Fill in `DATABASE_URL`, `SUPABASE_URL` and `SUPABASE_KEY` with the team's Supabase credentials)*

5. Set up the database (first time only, or after a pull that adds tables; every script is safe to rerun):
   ```bash
   python -m app.scripts.seed_stations          # stations from NY Open Data
   python -m app.scripts.seed_subway_lines      # line colors and shapes
   python -m app.scripts.setup_storage          # avatar storage bucket
   python -m app.scripts.setup_safe_commute     # SafeCommute trips, groups, chat and ratings
   python -m app.scripts.setup_reports          # incident reports and upvotes
   python -m app.scripts.seed_demo              # optional: a demo account with sample data
   ```

6. Start the FastAPI development server:
   ```bash
   uvicorn app.main:app --reload --port 8000
   ```
   The backend API will be available at [http://localhost:8000](http://localhost:8000). Interactive Swagger API docs are at [http://localhost:8000/docs](http://localhost:8000/docs).

---

### 2. Frontend Setup (React + Vite)

1. Open a **second terminal** and navigate to the frontend directory:
   ```bash
   cd frontend
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Create your local `.env.local` file from the example:
   * **Windows:**
     ```powershell
     copy .env.example .env.local
     ```
   * **macOS / Linux:**
     ```bash
     cp .env.example .env.local
     ```
   *(Set `VITE_API_BASE_URL=http://localhost:8000`, plus `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`)*

4. Start the Vite development server:
   ```bash
   npm run dev
   ```
   The frontend app will be running at [http://localhost:5173](http://localhost:5173). Open it in a regular browser to use "Near me" location search.
