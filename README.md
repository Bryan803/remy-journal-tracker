# Remy - Habit Tracker & Journal

[![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-4-38B2AC?logo=tailwind-css)](https://tailwindcss.com/)
[![Tests](https://img.shields.io/badge/Tests-284%20passing-green)](./tests)
[![License](https://img.shields.io/badge/License-MIT-blue)](#license)

A modern, full-featured habit tracking and journaling application built with Next.js, React, and Supabase. Track your daily habits with flexible scheduling, visualize progress with interactive calendars and statistics, and reflect on your journey with a markdown-powered journal.

## ✨ Key Features

### Habit Tracking

- **5 Flexible Habit Types**
  - Yes/No - Simple completion tracking
  - Count - Track numeric progress (e.g., "8 glasses of water")
  - Timed - Log duration (e.g., "30 min workout")
  - Time - Record a clock time (e.g., "Bed by 10:30 PM")
  - Input - Capture notes with each completion

- **4 Scheduling Options**
  - Daily - Every single day
  - Specific Days - Custom days of the week
  - Times Per Week - Hit a target number per week
  - Every X Days - Custom intervals

### Calendar & Visualization

- Interactive calendar view with completion color coding
- Visual progress tracking across months and years
- Habit statistics with streak tracking
- Daily, weekly, and monthly completion metrics

### Weekly Planner

- Monday–Sunday 24-hour schedule with vertical and horizontal time axes
- Standalone recurring events, all-day spans, task work sessions, and scheduled habit blocks
- Multiple in-app reminder windows, read-only Notes cues, and Home reminder strips
- Typed daily-log templates with weekday defaults, snapshot history, autosave, and privacy
- Profile-local wall times and an RFC 5545-shaped recurrence subset designed for future calendar adapters
- Read-only Google Calendar and Microsoft Outlook connections with multiple accounts, privacy controls, and manual bounded refresh

### Journal

- Markdown-powered journal entries with live preview
- Image attachments with automatic compression
- Organize entries by category
- Search and filter functionality
- Auto-save with debouncing

### Organization & Customization

- Habit categories for organization
- Dark mode support with system preference detection
- Mobile-responsive design
- Secure authentication with Google OAuth

## 🛠️ Tech Stack

- **Frontend Framework**: [Next.js 16](https://nextjs.org/) with App Router
- **UI Library**: [React 19](https://react.dev/)
- **Language**: [TypeScript 5](https://www.typescriptlang.org/)
- **Styling**: [Tailwind CSS 4](https://tailwindcss.com/)
- **Backend & Database**: [Supabase](https://supabase.com/) (PostgreSQL)
- **Authentication**: [Supabase Auth](https://supabase.com/docs/guides/auth) with Google OAuth
- **File Storage**: [Supabase Storage](https://supabase.com/docs/guides/storage)
- **Unit Testing**: [Vitest](https://vitest.dev/) (294 tests)
- **E2E Testing**: [Playwright](https://playwright.dev/)
- **Code Quality**: ESLint, Prettier
- **Date Utilities**: [date-fns](https://date-fns.org/)
- **Markdown Editor**: [@uiw/react-md-editor](https://github.com/uiwjs/react-md-editor)

## 🚀 Getting Started

### Prerequisites

- **Node.js 24 LTS**
- **npm** or **yarn** package manager
- A [Supabase](https://supabase.com) account (free tier works great)

### Installation

1. **Clone the repository**

   ```bash
   git clone https://github.com/Bryan803/remy-journal-tracker.git
   cd remy-journal-tracker
   ```

2. **Install dependencies**

   ```bash
   npm install
   ```

3. **Set up environment variables**

   ```bash
   cp .env.example .env.local
   ```

   Edit `.env.local` with your Supabase credentials. See [Environment Variables](#environment-variables) below.

4. **Set up Supabase**
   Follow the complete setup guide in [`docs/supabase-setup.md`](./docs/supabase-setup.md):
   - Create a Supabase project
   - Run database migrations
   - Configure authentication
   - Set up storage buckets

5. **Run the development server**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in your browser.

### Running Tests

```bash
# Run unit tests with Vitest
npm test

# Run unit tests with UI
npm run test:ui

# Run E2E tests with Playwright
npm run test:e2e

# Run E2E tests with interactive UI
npm run test:e2e:ui
```

Public-route checks run without extra configuration. To include the
authenticated journeys, configure the dedicated test account described in
[`docs/e2e-testing.md`](./docs/e2e-testing.md). Never use a personal account or
commit E2E credentials/browser state.

## 🔐 Environment Variables

Create a `.env.local` file in the project root. You can use `.env.example` as a template.

```env
# Supabase Configuration
# Get these values from https://app.supabase.com/project/_/settings/api

# Your Supabase project URL
NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co

# Your Supabase anon/public key (safe to expose in browser)
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key-here

# Application URLs
# Production URL for OAuth redirects
NEXT_PUBLIC_SITE_URL=http://localhost:3000

# Optional read-only Planner calendar connections
CALENDAR_TOKEN_ENCRYPTION_KEY=base64-encoded-32-byte-key
GOOGLE_CALENDAR_CLIENT_ID=
GOOGLE_CALENDAR_CLIENT_SECRET=
MICROSOFT_CALENDAR_CLIENT_ID=
MICROSOFT_CALENDAR_CLIENT_SECRET=
MICROSOFT_CALENDAR_TENANT=common
```

### Getting Supabase Credentials

1. Go to [https://app.supabase.com](https://app.supabase.com)
2. Create a new project or select an existing one
3. Navigate to **Project Settings** → **API**
4. Copy your **Project URL** and **Anon Public Key**
5. For OAuth setup, see [docs/supabase-setup.md](./docs/supabase-setup.md#google-oauth-setup)

For production storage, environment, and OAuth hardening, see
[docs/production-security.md](./docs/production-security.md).

## 📁 Project Structure

```
remy-journal-tracker/
├── src/
│   ├── app/                    # Next.js App Router pages and layouts
│   ├── components/            # React components
│   │   ├── habits/            # Habit-related components
│   │   ├── journal/           # Journal-related components
│   │   ├── calendar/          # Calendar components
│   │   ├── planner/           # Weekly schedule and planner workflows
│   │   ├── stats/             # Statistics components
│   │   └── ui/                # Shared UI components
│   ├── actions/               # Next.js Server Actions
│   │   ├── habits.ts          # Habit CRUD operations
│   │   ├── journal.ts         # Journal CRUD operations
│   │   └── categories.ts      # Category CRUD operations
│   ├── lib/                   # Utility functions and business logic
│   │   ├── habits/            # Habit scheduling and tracking logic
│   │   ├── stats/             # Statistics calculations
│   │   ├── storage/           # Supabase storage utilities
│   │   └── utils/             # General utilities
│   ├── hooks/                 # Custom React hooks
│   ├── types/                 # TypeScript type definitions
├── proxy.ts                   # Supabase session refresh and route protection
├── tests/                     # Test files
│   ├── unit/                  # Unit tests
│   └── e2e/                   # E2E tests
├── docs/                      # Documentation
│   ├── supabase-setup.md      # Supabase configuration guide
│   ├── supabase-storage-setup.md
│   └── schema.md              # Database schema documentation
├── public/                    # Static assets
├── package.json               # Project dependencies
├── tsconfig.json              # TypeScript configuration
├── vitest.config.ts           # Vitest configuration
└── playwright.config.ts       # Playwright configuration
```

## 📚 Documentation

Detailed documentation is available in the `docs/` directory:

- **[supabase-setup.md](./docs/supabase-setup.md)** - Complete Supabase configuration guide including:
  - Project setup
  - Database schema creation
  - Row-level security policies
  - Google OAuth configuration

- **[supabase-storage-setup.md](./docs/supabase-storage-setup.md)** - Storage bucket configuration for journal attachments

- **[schema.md](./docs/schema.md)** - Database schema documentation with table definitions
- **[calendar-integrations.md](./docs/calendar-integrations.md)** - Google Calendar and Microsoft Outlook OAuth setup

## 🔨 Development

### Available Commands

| Command               | Description                                       |
| --------------------- | ------------------------------------------------- |
| `npm run dev`         | Start development server at http://localhost:3000 |
| `npm run build`       | Build for production                              |
| `npm start`           | Start production server                           |
| `npm run lint`        | Run ESLint                                        |
| `npm run typecheck`   | Run the TypeScript compiler without emitting      |
| `npm test`            | Run unit tests with Vitest                        |
| `npm run test:run`    | Run the unit test suite once                      |
| `npm run test:ui`     | Run unit tests with interactive UI                |
| `npm run test:e2e`    | Run E2E tests with Playwright                     |
| `npm run test:e2e:ui` | Run E2E tests with interactive UI                 |
| `npm run audit:prod`  | Audit production dependencies                     |
| `npm run verify`      | Run the complete local quality gate               |

### Code Quality

The project uses:

- **ESLint** for code linting
- **Prettier** for code formatting
- **TypeScript** for type safety
- **Vitest** for unit testing
- **Playwright** for E2E testing

### Development Workflow

1. Create a feature branch
2. Make your changes
3. Run tests: `npm test`
4. Lint and format: `npm run lint`
5. Commit with clear messages
6. Push and create a pull request

## 🧪 Testing

### Unit Tests (294 tests)

Located in `tests/unit/` using [Vitest](https://vitest.dev/):

```bash
npm run test:run
```

Tests cover:

- Habit scheduling logic
- Completion tracking
- Statistics calculations
- Utility functions
- Component rendering

### E2E Tests

Located in `tests/e2e/` using [Playwright](https://playwright.dev/):

```bash
npm run test:e2e
```

Tests cover:

- User authentication flow
- Habit creation and management
- Journal entry creation
- Calendar interaction
- Statistics display

### TDD Approach

This project follows Test-Driven Development (TDD) principles:

- Tests are written before implementation
- High test coverage ensures reliability
- Continuous testing during development

## 📦 Deployment

### Deploy to Vercel (Recommended)

Remy can be hosted on [Vercel](https://vercel.com/). Follow the
[deployment guide](./docs/deployment.md) and
[production security guide](./docs/production-security.md) so previews remain
private and OAuth redirects are configured correctly.

### Deploy Elsewhere

Remy can be deployed to any platform that supports Node.js:

- [Netlify](https://www.netlify.com/)
- [Railway](https://railway.app/)
- [Render](https://render.com/)
- Traditional VPS/containers

### Prerequisites for Deployment

1. A deployed [Supabase](https://supabase.com/) project
2. Environment variables configured
3. Database migrations applied
4. Storage buckets created and policies configured

See [docs/supabase-setup.md](./docs/supabase-setup.md) for complete setup instructions.

## 🏗️ Architecture

### Client-Server Architecture

- **Client**: React components with Next.js App Router
- **Server**: Next.js Server Actions for secure API calls
- **Database**: PostgreSQL via Supabase
- **Storage**: Supabase Storage for images and attachments
- **Auth**: Supabase Auth with JWT tokens

### State Management

- React hooks for component state
- Server Actions for data mutations
- React Query patterns for data fetching (via Server Actions)

### Type Safety

Full end-to-end TypeScript:

- Auto-generated database types from Supabase schema
- Component prop types
- API response types

## 🤝 Contributing

Contributions are welcome! Please:

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Make your changes
4. Add or update tests
5. Run `npm test` to ensure all tests pass
6. Commit your changes (`git commit -m 'Add amazing feature'`)
7. Push to your branch (`git push origin feature/amazing-feature`)
8. Open a Pull Request

## 📝 License

This project is licensed under the MIT License - see the [LICENSE](./LICENSE) file for details.

## 🙏 Acknowledgments

- Built with [Next.js](https://nextjs.org/) and [React](https://react.dev/)
- Styled with [Tailwind CSS](https://tailwindcss.com/)
- Powered by [Supabase](https://supabase.com/)
- Tested with [Vitest](https://vitest.dev/) and [Playwright](https://playwright.dev/)

## 📧 Contact & Support

For questions, issues, or suggestions, please open an issue in the repository.

---

**Happy tracking! 🚀**
