# MASTER PROMPT — WHAT DID I MISS?

## 1. Project Overview

Build a complete, secure, responsive application called **What Did I Miss?**

The application helps users catch up on important messages, notifications, emails, and updates from supported applications through a unified dashboard.

Do not treat the project as only a static HTML interface. Develop the frontend, backend, integrations, authentication, database, and testing as a complete system.

## 2. First Step: Analyze the Existing Project

Before modifying code:

1. Inspect the entire project directory.
2. Identify the existing frontend, backend, assets, configuration files, and dependencies.
3. Read all existing `PROMPT.md`, `prompt.md`, `README.md`, and relevant documentation files.
4. Identify implemented features, incomplete features, bugs, and missing integrations.
5. Preserve working functionality.
6. Prepare a short implementation plan.
7. Do not overwrite existing files without understanding their purpose.

Use the existing technology stack where practical. Explain any necessary architectural changes.

## 3. Frontend Requirements

Create a professional, modern, responsive user interface.

Include:

* Dashboard overview.
* Connected applications page.
* Notifications and message summaries.
* Search, filtering, and sorting.
* Unread and important message indicators.
* Application connection status.
* User profile and settings.
* Loading, empty, error, and success states.
* Responsive desktop, tablet, and mobile layouts.
* Accessible forms, buttons, and navigation.

Use reusable components and maintain a consistent design system.

If an existing HTML dashboard is available, improve it instead of unnecessarily rebuilding it from scratch.

## 4. Backend Requirements

Implement a suitable backend using the existing stack or recommend a practical stack after inspecting the project.

The backend should provide:

* REST APIs or another appropriate API architecture.
* Authentication and authorization.
* User-specific data isolation.
* Application connection management.
* Message and notification processing.
* Secure storage of integration credentials.
* Database access and migrations.
* Request validation.
* Rate limiting where appropriate.
* Structured error handling and logging.
* Background processing for tasks that should not block requests.

Never simulate successful integration when the actual API is not connected.

## 5. Database Requirements

Design a database schema appropriate to the selected database.

Consider entities for:

* Users.
* Connected applications.
* OAuth accounts and token metadata.
* Messages and notifications.
* Summaries.
* User preferences.
* Synchronization history.
* Webhook event records.

Use primary keys, foreign keys, indexes, timestamps, and appropriate uniqueness constraints.

Store only the information required by the application. Apply user-level access controls and suitable retention policies.

Do not store plaintext passwords or expose access tokens in frontend code.

## 6. WhatsApp and Meta Integration

Implement WhatsApp integration through the official Meta-supported APIs where applicable.

Requirements:

1. Identify whether the application needs WhatsApp Business Platform, Meta Login, or another officially supported integration.
2. Configure the appropriate Meta developer application and products.
3. Implement the required OAuth or access-token authorization flow.
4. Request only necessary permissions.
5. Configure and verify webhooks where required.
6. Validate webhook authenticity and handle duplicate events.
7. Process only messages and events that the authorized API actually makes available.
8. Store relevant event metadata securely.
9. Handle token expiration, revoked permissions, rate limits, and API errors.
10. Provide clear connection and disconnection controls.

Important limitations:

* Do not assume that an ordinary personal WhatsApp account can be accessed through the WhatsApp Business Platform.
* Do not promise unrestricted access to a user's personal chats or message history.
* Respect Meta's product requirements, review processes, permissions, and messaging policies.
* Never bypass platform restrictions.

If setup requires developer credentials, business verification, app review, or user authorization, explain the exact steps required.

## 7. Other Application Integrations

Create a reusable integration architecture for additional services, such as:

* Gmail or supported email providers.
* Google Calendar.
* Slack.
* Microsoft services.
* Other applications with official APIs.

For each integration:

1. Confirm the official API and available capabilities.
2. Configure OAuth or the appropriate authentication mechanism.
3. Request the minimum necessary scopes.
4. Implement connection, synchronization, and disconnection.
5. Normalize supported data into a common internal format.
6. Handle pagination, rate limits, retries, and token refresh.
7. Respect provider policies and user permissions.

Do not claim an application is connected until authorization and a real API verification have succeeded.

## 8. Unified Notification System

Create a common format for supported notifications and messages.

Each record should contain, where available:

* Source application.
* External record identifier.
* Sender or source.
* Title and content preview.
* Timestamp.
* Read or unread status.
* Importance.
* Link to the original item.
* Synchronization status.

Avoid unnecessary duplication by using appropriate external identifiers and database constraints.

## 9. Summarization and Prioritization

Allow users to identify important updates and catch up efficiently.

Potential features:

* Daily or periodic summaries.
* Important-message detection.
* Deadline and event extraction.
* Grouping by application.
* Search and filtering.
* User-controlled summary preferences.

Clearly distinguish verified information from generated summaries. Preserve links to original items and avoid inventing message content or events.

## 10. Security and Privacy

Follow secure development practices.

* Keep API secrets in server-side environment variables or a secure secret manager.
* Never commit `.env` files or credentials.
* Provide a safe `.env.example` with placeholder values.
* Use secure authentication and authorization.
* Validate inputs and sanitize outputs.
* Protect against common web vulnerabilities.
* Verify webhook signatures where supported.
* Encrypt sensitive data appropriately.
* Implement token revocation and secure disconnection.
* Avoid logging passwords, tokens, and private message contents.
* Restrict access to each user's own records.
* Provide appropriate data deletion and retention controls.

## 11. Testing and Debugging

Create tests for:

* Backend endpoints.
* Authentication and authorization.
* Database operations.
* OAuth callbacks.
* Webhook validation.
* Duplicate event handling.
* Token expiration.
* API failures and rate limits.
* Frontend interactions.
* User data isolation.

Run the available tests and fix discovered issues.

Never state that a feature works unless it has been tested or clearly identify it as unverified.

## 12. Configuration and Documentation

Provide:

* Project setup instructions.
* Required runtime and dependency versions.
* Installation commands.
* Environment-variable documentation.
* Database initialization and migration instructions.
* API documentation.
* OAuth configuration instructions.
* Webhook configuration instructions.
* Testing commands.
* Development and deployment instructions.
* Troubleshooting guidance.

Do not include real secrets in documentation.

## 13. Implementation Order

Implement the project in this order:

Phase 1: Inspect the existing codebase and identify missing features.

Phase 2: Finalize the architecture, database, and configuration.

Phase 3: Improve the frontend and connect it to real backend endpoints.

Phase 4: Implement authentication and user-specific data access.

Phase 5: Build the integration framework.

Phase 6: Connect and test the first supported external application.

Phase 7: Add additional integrations one at a time.

Phase 8: Implement synchronization, summaries, search, and prioritization.

Phase 9: Add tests, resolve bugs, and review security.

Phase 10: Document setup and prepare deployment.

## 14. Development Rules

* Read existing files before editing them.
* Prefer small, understandable, maintainable changes.
* Reuse existing working components.
* Do not introduce unnecessary dependencies.
* Never hardcode secrets.
* Do not replace real backend functionality with mock data.
* Clearly label any temporary mock data.
* Do not invent API endpoints, permissions, or provider capabilities.
* Report missing credentials and external setup requirements.
* Run relevant tests after changes.
* Keep documentation synchronized with implementation.
* Do not mark incomplete tasks as completed.

## 15. Completion Criteria

The project is complete only when:

* The application runs using documented instructions.
* The frontend communicates with the backend.
* Database operations work correctly.
* Authentication and user isolation are tested.
* Configured integrations use their actual supported APIs.
* Connection failures are handled gracefully.
* Required tests pass, or remaining failures are documented.
* Security-sensitive configuration is protected.
* All remaining manual setup requirements are clearly listed.

## Final Instruction

Start by analyzing the existing project and all relevant prompt files. Consolidate their requirements into this master specification, identify conflicts and missing details, and then implement the project incrementally.

Preserve valid existing requirements. Do not silently discard useful instructions. At the end of each phase, report files changed, features implemented, tests performed, known issues, and the next recommended step.
