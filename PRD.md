# Tengle
## Product Requirements Document (PRD)

**Version:** 1.2  
**Status:** Product baseline with confirmed gameplay decisions  
**Product:** Tengle  
**Document purpose:** Define the product vision, gameplay, functional requirements, user experience, technical expectations and MVP scope.

## Changelog

| Version | Date | Changes |
|---|---|---|
| 1.2 | 2026-12-08 | Hosting pattern (container platform + managed PostgreSQL, one EU region, CDN, vendor open), scale target (10k DAU at launch, path to 1M), UK GDPR with EU residency, PWA first then Android/iOS via Capacitor, cookieless EU-hosted analytics, generated editable usernames, registration providers (email magic link, Apple, Google; post-MVP), 2 s late-answer grace, AI-drafted content with human approval. See §12.1, §12.2, §12.3, §18 and ADR-0012 to ADR-0014. |
| 1.1 | 2026-12-08 | Per-difficulty round timers (Easy 120 s, Medium 90 s, Hard 60 s; Mixed Unlimited 90 s) replace the global 60-second timer. Skip-and-return to skipped questions while time remains; answered questions locked. End round action. Relaxed (untimed) mode for Unlimited only. Daily reset confirmed at midnight Europe/London for all players. Daily difficulties playable in any order. Word order and abbreviations matched through curated aliases only. Content types limited to objective and data-dependent. Question quality checklist referenced. Backend direction decided: Node.js + TypeScript modular monolith with PostgreSQL (hosting still open). See §3, §5.1, §8, §12.1, §18. |
| 1.0 | — | Initial product baseline. |

---

# 1. Product Overview

## 1.1 Product vision

Tengle is a competitive trivia game built around ranked factual knowledge.

Unlike traditional trivia games, where players simply need to provide the correct answer, Tengle challenges players to identify an answer's position within a verified top-ten ranking.

Players submit one answer per question. The less obvious the correct answer, the greater the potential score.

The product combines:
- Short, time-constrained trivia rounds.
- Factual, ranked questions.
- Risk-versus-reward scoring.
- Daily challenges that encourage repeat visits.
- Unlimited gameplay.
- Competition between friends.
- Personal performance tracking and achievements.

The objective is to create a simple game that is easy to understand, quick to play and difficult to master.

## 1.2 Core value proposition

**One question. One answer. One chance to score.**

Players must decide whether to submit the obvious answer, which may earn fewer points, or take a calculated risk on a less obvious answer that could earn more.

The excitement comes from knowing that an answer can be correct but still not be the highest-scoring answer.

## 1.3 Target audience

Initial target audience:
- Casual trivia and quiz players.
- Friends and family who enjoy competing.
- General knowledge enthusiasts.
- Players who enjoy daily challenges and leaderboards.
- Mobile and desktop web users.

The product should be accessible to casual players while providing enough depth to encourage regular engagement.

---

# 2. Product Principles

The following principles should guide product and engineering decisions.

1. **Simplicity first:** Players should understand the rules within seconds.
2. **One answer only:** Each question allows one submitted answer.
3. **Risk and reward:** Lower-ranked correct answers earn more points.
4. **Factual integrity:** Every ranking must be defensible and supported by sources.
5. **Fast gameplay:** A complete round should take at most three minutes on the clock.
6. **Persistent progress:** Players should never lose valid progress simply because they close their browser.
7. **Accessible competition:** Players can participate without creating an account.
8. **Social retention:** Friends should be able to challenge and compare results asynchronously.
9. **Fairness:** Scoring, timing and leaderboard results must be server-authoritative.
10. **Content quality over quantity:** Poorly verified questions should never be published just to increase the question count.

---

# 3. Core Gameplay

## 3.1 Game modes

The product will have two primary game modes.

### Daily Challenges

Three daily difficulties:
- Easy
- Medium
- Hard

Each difficulty contains six questions.

All players receive the same questions for the same challenge date and difficulty.

Each difficulty can only be attempted once per player per challenge date.

The three difficulties can be played in any order. There is no gating between them.

### Unlimited Trivia

Players can continue playing without daily attempt restrictions.

Requirements:
- Six questions per round.
- One round timer per round, set by difficulty (see §3.5), or no timer in Relaxed mode.
- Category selection where available.
- Randomised question selection.
- Difficulty selection or a balanced default.
- Unlimited round history.
- Unlimited leaderboard participation (timed rounds only).

Unlimited rounds should not count towards daily streaks.

#### Relaxed mode (Unlimited only)

Players can choose an untimed Relaxed mode for Unlimited rounds. It exists for players who cannot play against a clock (see §11.4).

- Available in Unlimited only. Daily Challenges are always timed.
- Relaxed rounds are excluded from leaderboards and achievements.
- Streaks are unaffected, because Relaxed rounds are Unlimited rounds.
- Relaxed rounds appear in round history, labelled as Relaxed, and are excluded from timed statistics.

## 3.2 Round structure

Every round contains exactly six questions.

The player has one round countdown to answer all six questions. Its length depends on difficulty (see §3.5): Easy, Medium and Hard 180 seconds each.

The timer does not reset between questions.

Example:

| Question | Answer | Points |
|---|---|---:|
| 1 | Answer submitted | 4 |
| 2 | Answer submitted | 9 |
| 3 | Skipped | 0 |
| 4 | Answer submitted | 2 |
| 5 | Answer submitted | 7 |
| 6 | Answer submitted | 5 |
| **Total** | | **27** |

Maximum possible score per round: 60 points.

The timer starts when the round begins and continues regardless of whether the player changes browser tabs or closes the browser.

## 3.3 Scoring rules

Each question has a verified ranking of ten answers.

Points correspond directly to the answer's rank.

| Answer rank | Points awarded |
|---:|---:|
| 1 | 1 |
| 2 | 2 |
| 3 | 3 |
| 4 | 4 |
| 5 | 5 |
| 6 | 6 |
| 7 | 7 |
| 8 | 8 |
| 9 | 9 |
| 10 | 10 |
| Outside top 10 | 0 |
| Invalid answer | 0 |
| Skipped | 0 |

A lower-ranked answer is worth more points.

The maximum score for a round is 60.

## 3.4 Answer submission

Requirements:
- Only one answer can be submitted per question. After a miss, Easy allows one second guess on every question and Medium one per round (§3.5).
- The player cannot edit an answer after submission.
- The player can skip a question.
- Submitted answers receive immediate acknowledgement.
- The game should automatically progress to the next pending question.
- Answered questions are locked. The player cannot return to them.
- The player can return to skipped questions while time remains, either by selecting a skipped question or automatically once no unanswered questions remain.
- The round ends when no skipped or unanswered questions remain, when time expires, or when the player selects **End round**.
- **End round** is available once every question has been answered or skipped, and asks for confirmation. Remaining skipped questions score 0.
- When time expires, a non-empty draft for the current question is submitted.
- An answer submitted before the deadline must not be rejected simply because server processing finishes after the deadline.

Answer matching should support:
- Case-insensitive matching.
- Leading and trailing whitespace removal.
- Reasonable spelling variations, within bounded and guarded typo tolerance.
- Known aliases and alternative names.
- Alternative word order and common abbreviations, **only through curated aliases** authored per answer. The matcher does not reorder words or expand abbreviations automatically.

Matching must be conservative. Similarity alone must not cause unrelated answers to be accepted.

## 3.5 Timer and expiry

The timer covers the whole round. Its duration is set by difficulty:

| Round | Duration |
|---|---:|
| Easy | 180 seconds |
| Medium | 180 seconds |
| Hard | 180 seconds |
| Mixed difficulty (Unlimited only) | 180 seconds |
| Relaxed (Unlimited only) | Untimed |

The levels also play differently (ADR-0020), and in the Daily each level uses only questions labelled with its own difficulty (ADR-0051):

- **Easy:** one second guess on every question, after a miss (ADR-0035). Also one help per round: 30 more seconds or a reveal (ADR-0055).
- **Medium:** one second guess per round, after a miss, and one reveal: an answer from the top 5 is shown with its rank, and scores nothing (ADR-0055).
- **Hard:** a miss sets the score back to 0, and the round goes on: later questions still score (ADR-0035). Skipping is safe. With points to lose, each answer is confirmed first ("Are you sure?"), with Skip beside it.

A full Daily Challenge (all three difficulties) has 540 seconds of play time.

Requirements:
- The duration is fixed when the round starts and stored with the round, so later changes to the table never alter past rounds.
- Timer starts on the server when the round begins.
- Deadline is stored server-side.
- Closing the browser does not pause the timer.
- Returning to an expired round displays its final result.
- Players cannot restart an expired daily attempt.
- Answers received after the deadline are rejected.
- A player who submits an answer before the deadline should receive fair validation even if processing completes afterwards.

The durations should be validated through usability testing and beta answer-rate data. Times must not be compared across difficulties, because each difficulty has a different time budget.

---

# 4. Player Identity and Accounts

## 4.1 Guest-first identity

**Confirmed product decision: Players start as guests.**

Registration must not be required to play.

On first visit:
1. Generate a unique player identity on the backend.
2. Create a guest player profile.
3. Establish a secure player session.
4. Persist progress against that player identity.
5. Allow the player to start a game immediately.

Guest players should be able to:
- Play Daily Challenges.
- Play Unlimited Trivia.
- Save scores and round history.
- Maintain streaks.
- Earn achievements.
- Shuffle a made-up username, and choose an avatar. Signed-in players can type a username (ADR-0041).
- Participate in friend competition, subject to the social profile requirements.

## 4.2 Optional registration

Players can register at a later point.

Registration should:
- Link authentication credentials to the existing player.
- Preserve all game history.
- Preserve achievements and streaks.
- Preserve friendships and challenge history where applicable.
- Enable cross-device access.
- Avoid creating duplicate player profiles.

The player identity must be independent of the authentication mechanism.

A player should not need to register simply to preserve progress on their existing device.

## 4.3 Player profile

A player profile should contain:

- Unique player ID.
- Username.
- Unique player code.
- Avatar.
- Guest or registered status.
- Account creation date.
- Total rounds played.
- Total points earned.
- Highest round score.
- Current daily streak.
- Longest daily streak.
- Achievement history.
- Friend connections.
- Daily challenge history.
- Unlimited round history.
- Category performance statistics.
- Privacy preferences.

---

# 5. Daily Challenges and Streaks

## 5.1 Daily challenge rules

Each challenge date has three published difficulties:
- Easy.
- Medium.
- Hard.

Each difficulty contains six questions.

Requirements:
- The same challenge content is provided to every player for a given date and difficulty.
- Each player receives one attempt per difficulty.
- Challenge content cannot change after publication.
- Each challenge has a unique date and version.
- All challenge dates follow a shared reset schedule.
- Store timestamps in UTC. The challenge timezone is **Europe/London**.
- The three difficulties can be played in any order.

**Confirmed product decision: The Daily Challenge resets at midnight Europe/London time for all players, wherever they are.** The reset follows UK daylight saving (00:00 GMT in winter, 00:00 BST in summer). The challenge date is the Europe/London calendar date, not the player's device date. A round started before the reset stays bound to the date it started on.

## 5.2 Daily streak rules

**Confirmed product decision: Completing any one Daily Challenge difficulty maintains the streak.**

Examples:

| Player activity | Streak result |
|---|---|
| Completes Easy | Maintained |
| Completes Medium | Maintained |
| Completes Hard | Maintained |
| Completes all three | Maintained |
| Plays Unlimited only | Not maintained |
| Completes no Daily Challenge for one day | Maintained, at most once in any seven days; the day isn't counted |
| Completes no Daily Challenge for two days in a row | Broken |

A player does not need to complete the same difficulty each day. A missed day is covered automatically: nothing is spent, bought or earned ([ADR-0044](docs/adr/0044-streaks-cover-one-missed-day.md)).

## 5.3 Streak achievements

Suggested milestones:
- 3 consecutive days.
- 7 consecutive days.
- 14 consecutive days.
- 30 consecutive days.
- 100 consecutive days.

Completing all three Daily Challenges on the same day should qualify for a separate achievement.

Suggested achievement: **Daily Triple**.

The backend must calculate streaks using challenge dates rather than client device time.

Relaxed rounds do not earn achievements.

---

# 6. Social Competition and Friends

## 6.1 Competition model

**Confirmed product decision: Support both Daily and Unlimited friend competition.**

Competition should initially be asynchronous. Real-time multiplayer is outside the MVP scope.

## 6.2 Daily leaderboards

Friends should be able to compare:
- Easy scores.
- Medium scores.
- Hard scores.
- Combined daily scores.

The combined daily score has a maximum of 180 points.

Completion status must be displayed separately from score.

A player who has not attempted a difficulty should be shown as "Not played", rather than being presented as though they scored zero.

## 6.3 Unlimited leaderboards

Support:
- Weekly points.
- Monthly points.
- Personal best round score.

Leaderboard periods should be calculated using a shared timezone (Europe/London) and clearly displayed dates.

Relaxed rounds are excluded from all leaderboards.

The system should retain the individual round records behind aggregated leaderboard results.

## 6.4 Friend management

The social system should eventually support:
- Username search.
- Unique player codes.
- Friend requests.
- Accepting and rejecting requests.
- Removing friends.
- Blocking players.
- Viewing friend profiles.
- Viewing Daily and Unlimited leaderboards.
- Sending direct challenge invitations.

## 6.5 Shareable challenges

Players should be able to challenge friends through a shareable link.

Example journey:
1. Player completes a Daily Hard round.
2. Player selects "Challenge a Friend".
3. The system creates a unique challenge invitation.
4. Player shares the link.
5. Friend opens the link and plays the same questions.
6. Both players can compare results.

Challenge invitations must not reveal answers before the recipient completes their attempt.

This feature should be prioritised ahead of a fully featured friend management system because it provides a simple social acquisition mechanism.

---

# 7. Results and Feedback

## 7.1 During gameplay

Provide:
- Current question number.
- Progress through six questions.
- Countdown timer (not shown in Relaxed mode).
- Answer input.
- Submit action.
- Skip action.
- Navigation back to skipped questions.
- End round action.
- Immediate submission acknowledgement.

Avoid revealing the full ranking before the round ends.

## 7.2 End-of-round results

The results screen should include:
- Total score, without the maximum, and a verdict on it for that level.
- Number of correct answers.
- Number of missed or skipped questions.
- Time taken.
- Individual question results.
- Submitted answer.
- Correct answer rank.
- Points awarded.
- Complete top-ten ranking.
- Short explanation or interesting fact.
- Supporting source.

The results experience is a major part of the product. It should reward curiosity and encourage players to learn something, even when they score poorly.

## 7.3 Sharing

Provide spoiler-free share cards containing:
- Game mode.
- Difficulty, where relevant.
- Score.
- Date.
- Completion indicator.
- Brand identity.

Do not reveal the answers or rankings in the default share card.

---

# 8. Question Content and Editorial Management

## 8.1 Content principles

Questions must use factual, verifiable rankings.

Only two content types are allowed:

| Content type | Examples | Rule |
|---|---|---|
| Objective | Largest countries, longest rivers, highest mountains | Preferred |
| Data-dependent | Most spoken languages, highest-grossing films, career records | Allowed with a dated ranking, dated methodology and dated source |

Subjective rankings (for example best footballers or greatest films) are not allowed.

Examples of suitable questions:
- Largest whale species by length or mass.
- Most widely spoken native languages by number of native speakers.
- Highest-grossing films using a clearly defined methodology.
- Most populous cities using a clearly defined geographical boundary.

Every question must define what is being ranked.

For example:
- Population: city proper, urban area or metropolitan area?
- Languages: native speakers or total speakers?
- Animals: length, mass or another measure?
- Films: nominal box office or inflation-adjusted box office?

## 8.2 Question metadata

Each question should include:
- Question ID.
- Question text.
- Category.
- Difficulty.
- Ranking methodology.
- Ten ranked answers.
- Accepted aliases for each answer.
- Source URLs.
- Source publication or retrieval date.
- Ranking effective date.
- Content version.
- Editorial approval status.
- Explanation or interesting fact.

## 8.3 Content production pipeline

Recommended pipeline:

1. Generate candidate question ideas.
2. Identify authoritative data sources.
3. Retrieve and verify the ranking.
4. Validate all ten answers and their ordering.
5. Define accepted aliases.
6. Run automated quality checks.
7. Complete human editorial review.
8. Approve and publish.
9. Monitor player answer patterns and question performance.

AI can assist with question generation and data extraction, but must not independently publish unverified rankings.

## 8.4 Content quality requirements

Every published question must:
- Have a clear and unambiguous interpretation.
- Have ten verified answers.
- Have a defensible ranking methodology.
- Include supporting sources.
- Have no unresolved ranking ties.
- Have accepted aliases defined.
- Be suitable for the selected difficulty.
- Be answerable within the round timer for its difficulty (about 10 to 20 seconds per question).
- Have an interesting post-round reveal.

Published Daily Challenge content must remain immutable after publication.

Each question is scored against the 10-point editorial quality checklist in [ADR-0001](docs/adr/0001-question-data-schema.md) (addendum "editorial quality standard"). Automated items are enforced by content lint; human items are recorded per question by the reviewer.

---

# 9. User Experience and Interface Requirements

## 9.1 Primary screens

The initial product should include:

### Home screen
- Product branding.
- Daily Easy, Medium and Hard challenges.
- Daily streak indicator.
- Unlimited Trivia entry point.
- Player profile access.
- Friend competition entry point.

### Gameplay screen
- Six-question progress indicator, with skipped questions selectable.
- Round countdown timer.
- Question text.
- Answer input.
- Submit, skip and end round actions.
- Clear visual feedback.

### Results screen
- Final score.
- Question-by-question results.
- Full rankings.
- Explanations and sources.
- Share result action.
- Play again or return home.

### Player profile
- Username and avatar.
- Current and longest streak.
- Lifetime points.
- Personal best.
- Round history.
- Achievements.
- Category statistics.

### Friends and leaderboards
- Friend list.
- Friend search and requests.
- Daily leaderboard.
- Unlimited leaderboard.
- Challenge invitations.

### Challenge invitation
- Challenge details.
- Inviting player.
- Start challenge action.
- Spoiler-free presentation.

## 9.2 UX principles

- Mobile-first responsive design.
- Fast loading and minimal friction.
- Accessible controls and readable typography.
- Clear visual distinction between correct, incorrect and skipped answers.
- Consistent navigation.
- No unnecessary registration prompts before gameplay.
- Avoid intrusive advertising during active rounds.
- Make the score and risk-versus-reward mechanic immediately understandable.

---

# 10. Functional Requirements

| ID | Requirement | Priority |
|---|---|---|
| FR-001 | Create guest player identity automatically | Must |
| FR-002 | Persist player progress remotely | Must |
| FR-003 | Provide Daily Easy, Medium and Hard challenges | Must |
| FR-004 | Provide Unlimited Trivia | Must |
| FR-005 | Six questions per round | Must |
| FR-006 | One timer per round, set by difficulty: 180 s for Easy, Medium, Hard and Mixed (Unlimited) | Must |
| FR-007 | One answer per question, plus a second guess after a miss: one on every question on Easy, one per round on Medium (ADR-0020, ADR-0035) | Must |
| FR-008 | Support skipping questions and returning to skipped questions while time remains | Must |
| FR-009 | Validate answers against accepted answer sets | Must |
| FR-010 | Calculate scores using ranking position | Must |
| FR-011 | Persist individual answers and round results | Must |
| FR-012 | Prevent repeat daily attempts | Must |
| FR-013 | Maintain streak after one completed daily difficulty | Must |
| FR-014 | Display full post-round rankings | Must |
| FR-015 | Display supporting question sources | Must |
| FR-016 | Provide player score history | Must |
| FR-017 | Support optional account registration and guest linking | Should |
| FR-018 | Support shareable challenge links | Should |
| FR-019 | Support friend connections | Should |
| FR-020 | Provide Daily friend leaderboard | Should |
| FR-021 | Provide Unlimited friend leaderboard | Should |
| FR-022 | Provide achievements | Should |
| FR-023 | Provide category performance statistics | Could |
| FR-024 | Provide push notifications | Could |
| FR-025 | Support real-time multiplayer | Future |
| FR-026 | Provide an End round action | Must |
| FR-027 | Provide an untimed Relaxed mode in Unlimited, excluded from leaderboards and achievements | Should |

---

# 11. Non-Functional Requirements

## 11.1 Performance

Initial targets:
- Home screen should load quickly on typical mobile connections.
- Gameplay interactions should feel immediate.
- Answer submission acknowledgement should normally occur within 500 ms.
- Results should be available promptly after round completion.
- Leaderboard views should normally load within 2 seconds.

These are proposed targets and should be validated against real usage.

## 11.2 Availability and reliability

- Persist valid submissions.
- Prevent duplicate scoring from repeated requests.
- Recover interrupted sessions.
- Preserve expired round results.
- Ensure daily challenges remain consistent.
- Use server-authoritative deadlines and scoring.

## 11.3 Security

- Secure guest sessions.
- Protect authentication tokens.
- Validate all game submissions server-side.
- Prevent client-side score manipulation.
- Apply rate limiting to sensitive endpoints.
- Protect player data.
- Support account deletion and privacy requests.
- Prevent unauthorised access to private profiles and challenge data.

## 11.4 Accessibility

Target WCAG 2.2 AA where practical.

Requirements:
- Keyboard accessibility.
- Sufficient colour contrast.
- Screen-reader-friendly controls.
- Visible focus states.
- Accessible timer presentation.
- An untimed alternative (Relaxed mode in Unlimited) for players who cannot play against a clock. Daily Challenges rely on the WCAG 2.2.1 essential-timing exception.
- Do not rely on colour alone to communicate correctness.

## 11.5 Scalability

The architecture should support:
- Increasing player numbers.
- Growing question libraries.
- Daily leaderboard aggregation.
- Unlimited round history.
- Friend networks.
- Future multiplayer capabilities.

Avoid introducing distributed systems or microservices unnecessarily during the MVP.

---

# 12. Technical Architecture

## 12.1 Proposed technology direction

The initial technical direction is:

| Layer | Proposed technology |
|---|---|
| Frontend | React + TypeScript, delivered as a **PWA first**; Android and iOS store apps later via Capacitor behind a decision gate (decided v1.2, ADR-0013) |
| Build tooling | Vite |
| UI | Component-based responsive design system |
| State management | Lightweight client state management |
| Backend | Node.js + TypeScript API (decided) |
| Database | PostgreSQL (decided) |
| Authentication | Guest sessions (cookie on web, bearer token in native builds); registration post-MVP with email magic link, Sign in with Apple and Google (decided v1.2, ADR-0009, ADR-0013) |
| Hosting | Regional container platform + managed PostgreSQL in one EU region, CDN in front on one hostname (pattern decided v1.2, ADR-0012; vendor open) |
| Analytics | Cookieless, EU-hosted client funnels plus gameplay KPIs computed from our own database (decided v1.2, ADR-0008 §9; vendor open) |
| Testing | Unit, integration and end-to-end testing |

**Decided (v1.1):** the backend is a Node.js + TypeScript **modular monolith** with PostgreSQL. It reuses the pure TypeScript domain from the prototype (scoring, answer matching, round state machine, daily key and selection) on the server, so client and server rules cannot drift.

**Decided (v1.2):** design for **10,000 daily active players at launch** with a staged path to **1,000,000** (ADR-0012): one Postgres primary with HA, horizontal stateless API instances, components such as a pooler, worker process, read replicas and table partitioning added only when measured triggers fire. Player data stays in one EU region (UK GDPR, EU residency).

## 12.2 Core backend modules

- Player and identity management.
- Authentication and guest sessions.
- Game session management.
- Question and content management.
- Answer validation.
- Scoring.
- Daily challenge management.
- Streak and achievement management.
- Friend management.
- Challenge invitations.
- Leaderboards.
- Analytics and reporting.
- Notifications (Web Push for the installed PWA; native push later).
- Background jobs (expiry sweeper, analytics forwarding, reminders, aggregation).

Content authoring is **offline tooling**, not a backend module: AI drafts, an automated verification pipeline and a local review app produce the question files that the import publishes (ADR-0014).

## 12.3 Core data entities

| Entity | Responsibility |
|---|---|
| Player | Persistent player identity |
| Account | Optional registered authentication |
| PlayerSession | Session management |
| PlayerProfile | Username, avatar and preferences |
| Question | Question content and metadata |
| QuestionAnswer | Ranked answers and aliases |
| DailyChallenge | Shared challenge content and date |
| Round | Individual game session |
| RoundAnswer | Submitted answer and awarded points |
| DailyProgress | Daily completion and combined score |
| PlayerStreak | Current and longest streak |
| Friendship | Social connections |
| ChallengeInvite | Shareable challenge invitation |
| LeaderboardEntry | Period-specific leaderboard result |
| Achievement | Achievement definitions |
| PlayerAchievement | Earned achievements |
| DailyAttempt | One attempt per player, Daily date and difficulty (ADR-0012) |
| PushSubscription | Opted-in reminder delivery per device (ADR-0013) |
| Entitlement | Future paid features from App Store, Google Play or web, provider-neutral (ADR-0013) |

## 12.4 Backend authority

The backend must be authoritative for:
- Player identity.
- Round start and expiry.
- Answer validation.
- Scoring.
- Daily attempt restrictions.
- Daily streaks.
- Achievement awards.
- Leaderboard eligibility.

The frontend should display game state, but must not be trusted to determine final scores.

## 12.5 Data integrity

The implementation must consider:
- Idempotent answer submission.
- Idempotent round completion.
- Atomic score persistence.
- Duplicate guest account linking.
- Immutable published daily challenges.
- Consistent leaderboard aggregation.
- Timezone and daylight saving changes.
- Expired and abandoned rounds.
- Concurrent requests.

---

# 13. Analytics and Success Metrics

The product should measure engagement and retention from the beginning.

## 13.1 Acquisition

- New players.
- Guest profile creation.
- Referral visits.
- Challenge invitation conversion.
- Share-link conversion.

## 13.2 Engagement

- Daily active players.
- Weekly active players.
- Rounds per player.
- Daily challenge completion.
- Unlimited rounds played.
- Average round completion time.
- Question skip rate.
- Round abandonment rate.

## 13.3 Retention

- Day 1 retention.
- Day 7 retention.
- Day 30 retention.
- Daily streak continuation.
- Return rate after completing a challenge.
- Returning guest players.
- Registered account conversion.

## 13.4 Social engagement

- Friends added.
- Challenge invitations sent.
- Challenge invitations accepted.
- Challenges completed.
- Daily leaderboard views.
- Unlimited leaderboard views.
- Shared score cards.

## 13.5 Content quality

- Question accuracy reports.
- Answer matching failures.
- Question completion rates.
- Question skip rates.
- Average score by difficulty.
- Ranking distribution of submitted answers.

Initial success targets should be established after a controlled beta rather than assuming industry benchmarks will translate directly to this product.

---

# 14. Monetisation Strategy

Monetisation should not compromise the core gameplay experience.

Potential revenue streams:
- Advertising.
- Ad-free premium subscription.
- Optional rewarded advertisements.
- Sponsored challenges.
- Premium question packs.
- Future partnerships.

Requirements:
- Never interrupt an active round with advertising.
- Do not show advertisements between individual questions.
- Consider advertisements after completed rounds.
- Apply frequency limits.
- Keep the game playable without payment.
- Do not introduce pay-to-win mechanics.

Monetisation should be introduced after the product demonstrates repeat engagement.

---

# 15. MVP Scope

The MVP should establish a complete, reliable and enjoyable game before introducing advanced social features.

## Included in MVP

### Gameplay
- Daily Easy, Medium and Hard.
- Unlimited Trivia.
- Six questions per round.
- Per-difficulty round timer (180 s for Easy, Medium, Hard and Mixed).
- One answer per question.
- Skip functionality, with return to skipped questions while time remains.
- End round action.
- Relaxed (untimed) mode in Unlimited.
- Rank-based scoring.
- Answer matching.
- Results and ranking reveal.

### Identity and persistence
- Guest-first onboarding.
- Persistent backend player identity.
- Saved game progress.
- Round history.
- Basic player profile.
- Streak calculation.

### Content
- Initial verified question library.
- Question categories.
- Difficulty classifications.
- Accepted answer aliases.
- Source references.
- Editorial approval process.

### User experience
- Responsive home screen.
- Gameplay screen.
- Results screen.
- Basic profile.
- Spoiler-free score sharing.

### Technical
- Backend API.
- PostgreSQL database.
- Server-side scoring and timing.
- Automated tests.
- Error handling.
- Basic product analytics.

## Excluded from initial MVP

- Real-time multiplayer.
- Tournaments.
- Clubs and teams.
- Advanced messaging.
- Virtual currencies.
- Lives or energy systems.
- Complex personalisation.
- Paid question packs.
- Advanced notification systems.

Friend leaderboards and shareable challenge links should follow as an early release once the core game and persistence are stable.

---

# 16. Delivery Roadmap

| Phase | Deliverables |
|---|---|
| Phase 1 – Product design | UX flows, wireframes, visual design and gameplay prototype |
| Phase 2 – Core foundation | Frontend, backend, database, guest identity and sessions |
| Phase 3 – Game engine | Questions, rounds, timer, answer validation and scoring |
| Phase 4 – Daily gameplay | Daily challenges, persistence, results and streaks |
| Phase 5 – Unlimited | Unlimited rounds, categories and history |
| Phase 6 – Beta | Question library, analytics, usability testing and bug fixes |
| Phase 7 – Social | Shareable challenges, friend connections and leaderboards |
| Phase 8 – Growth | Achievements, notifications, monetisation and optimisation |

The phases are logical delivery stages, not fixed calendar commitments.

---

# 17. Key Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Incorrect ranking data | Authoritative sources and editorial approval |
| Ambiguous questions | Explicit ranking methodology |
| Incorrect answer matching | Curated aliases and conservative matching |
| Timer manipulation | Server-authoritative deadlines |
| Lost guest progress | Backend persistence and secure sessions |
| Guest account duplication | Transaction-safe account linking |
| Cheating on leaderboards | Server-side scoring and validation |
| Low retention | Daily challenges, streaks and social competition |
| Poor question quality | Content review and player feedback |
| Excessive scope | Prioritised MVP and phased delivery |

---

# 18. Open Product Decisions

The following items still require decisions before or during implementation.

| Area | Decision required |
|---|---|
| Branding | Final logo, typography and visual identity |
| Categories | Which categories launch initially? |
| Question library | ~~How many verified questions are required for launch?~~ Recommended: 540 verified for closed beta, 1,080 for public launch (ADR-0014 §8); confirm |
| Difficulty | Rules decided in ADR-0020 (§3.5). Each Daily level uses only questions with its own label (ADR-0051); in Unlimited only Easy does (ADR-0032). |
| Social privacy | Are player profiles public by default or private by default? |
| Leaderboards | Should Unlimited leaderboards rank by total points or average score as well? |
| Monetisation | Advertising, premium subscription or both? (In store apps, subscriptions and ad removal must use App Store / Play billing, ADR-0013 §5) |
| Hosting vendor | Which provider implements the ADR-0012 pattern in an EU region? |
| Analytics vendor | PostHog Cloud EU (recommended) or Plausible EU, both cookieless (ADR-0008 §9) |
| Content corrections | If a played Daily is found wrong: correction note without rescoring (recommended) or rescoring? |
| Unlimited history retention | Keep per-answer detail forever, or compact rounds older than 12 months to a summary (recommended at scale, ADR-0012 §5)? |
| Push scope | Daily reminder and streak-at-risk only (recommended), or more types? |
| Legal review | Lawful basis, age and children's data, consent for pseudonymous server-side analytics, UK→EEA transfer, database rights on sourced rankings |
| Native apps | Go/no-go at the decision gate (ADR-0013 §6) |

### Closed in v1.2

| Area | Decision |
|---|---|
| Guest profiles | Usernames made up by the server; a player can shuffle for another (ADR-0031). A signed-in player can type one, within limits (ADR-0041) |
| Authentication | Email (a six-digit code, ADR-0022), Sign in with Apple and Google, post-MVP; Apple offered wherever Google is (ADR-0009 §5) |
| Content operations | AI drafts, automated verification, owner reviews and approves in a local review app, immutable publish (ADR-0014) |
| Hosting (pattern) | Regional container platform + managed PostgreSQL in one EU region, CDN on one hostname; vendor open (ADR-0012) |
| Scale | 10k DAU at launch, staged design to 1M DAU (ADR-0012) |
| Data protection | UK GDPR; player data resident in the EU (ADR-0009 §7) |
| Platforms | PWA first; Android and iOS via Capacitor after a decision gate (ADR-0013) |
| Analytics approach | Cookieless and EU-hosted; gameplay KPIs from our own database (ADR-0008 §9) |
| Late answers | Submissions received up to 2 s after the deadline are accepted, at most one per round (ADR-0010 §3) |

### Closed in v1.1

| Area | Decision |
|---|---|
| Daily reset | Midnight Europe/London for all players, following UK daylight saving (§5.1) |
| Daily order | Easy, Medium and Hard can be played in any order (§3.1, §5.1) |
| Round timer | 180 s for Easy, Medium, Hard and Mixed (§3.5) |
| Returning to questions | Skipped questions can be revisited while time remains; answered questions are locked; End round action (§3.4) |
| Accessible timing | Relaxed untimed mode in Unlimited only, excluded from leaderboards and achievements (§3.1) |
| Answer matching | Word order and abbreviations through curated aliases only (§3.4) |
| Content types | Objective and data-dependent only (§8.1) |
| Backend | Node.js + TypeScript modular monolith with PostgreSQL, reusing the pure TS domain (§12.1) |

---

# 19. Definition of MVP Success

The MVP is ready for wider release when:

1. A new player can start playing without registering.
2. Their guest profile and progress persist when they return.
3. A player can complete a six-question round within its difficulty's round timer.
4. Scoring correctly reflects the verified answer rankings.
5. Daily challenges are consistent across players.
6. A player can only attempt each daily difficulty once.
7. Completing any one daily difficulty maintains the streak.
8. Unlimited rounds can be played repeatedly.
9. Results display the correct answers, rankings and supporting sources.
10. Expired rounds cannot be restarted or manipulated.
11. The game works reliably across mobile and desktop browsers.
12. Core gameplay events and retention metrics are measurable.

---

# 20. Product Direction

Tengle should launch as a simple, fast and reliable trivia experience.

Its defining mechanic is the relationship between answer certainty and potential points. Daily challenges create a reason to return, Unlimited provides ongoing replayability, and friend competition gives players a reason to share the experience.

The product should prioritise:
- A polished core game.
- Reliable factual content.
- Guest-first persistence.
- Fair scoring.
- Daily engagement.
- Asynchronous social competition.

The long-term ambition is to build a recognisable trivia platform around a distinctive ranked-answer mechanic, rather than another generic quiz application.