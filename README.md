# TILA AI - AI-Powered Coding Tutor & Learning Platform

An intelligent coding education platform that combines AI tutoring, interactive code execution, learning roadmaps, and community features to help developers master programming concepts.

## Features

- **AI Coding Tutor** - Powered by Google Gemini for intelligent code explanations, debugging, and optimization
- **Interactive Code Editor** - Write, run, and test code with AI-simulated execution
- **Learning Roadmaps** - Visual learning paths for various programming topics
- **Coding Challenges** - Practice problems with difficulty levels (Easy/Medium/Hard)
- **Code Snippets Library** - Save and organize reusable code snippets
- **Voice Mentor** - ElevenLabs-powered voice interaction (optional)
- **Community Hub** - Share code, collaborate, and learn from others
- **User Progress Tracking** - Track solved problems, streaks, and achievements

## Multi-college platform (roles)

TILA AI is a college-controlled coding, assessment and placement-prep platform. One deployment serves many colleges; every college-owned record carries the college id and the API enforces the boundary.

| Role | What they get |
|------|---------------|
| **Super Admin** (platform owner) | Authorize colleges, set student/lecturer capacity, validity and feature entitlements, suspend/renew, manage the global DSA bank, AI usage per college, audit log |
| **College Admin** | Departments & batches, add lecturers/students, CSV bulk import, invitation links, enable/disable accounts, college analytics |
| **Lecturer** | Question bank (manual or AI drafts â†’ validate â†’ approve â†’ publish to departments/batches), timed assessments with server-side timers and auto-evaluation, results/analytics, learning material |
| **Student** | Dashboard, global DSA practice, college questions, assessments, learning material, progress, leaderboards, AI Tutor Lab (no voice agent, no AI course/challenge generation) |

### First run (development)

```bash
cd server
npm install
npm run seed:demo        # global DSA bank + demo college and accounts (password Demo@12345)
npm run dev
```

Demo logins: `owner@tila.dev` (super admin; uses `SUPER_ADMIN_PASSWORD` if set), `admin@demo.college`, `lecturer@demo.college`, `student1@demo.college` (CSE, sees the live test), `student2@demo.college` (ECE).

For a real deployment, run `npm run seed:questions` and `npm run seed:superadmin` instead of `seed:demo`.

**Code execution:** set `JUDGE0_URL` in `server/.env` to a Judge0 sandbox. Without it, outputs are predicted by the AI model and clearly labelled "AI-simulated". That mode is fine for trying the app but not for real grading.

**Global question bank:** `server/seed/build_question_bank.py` holds the problems with Python reference solutions. Running it regenerates `globalQuestions.json`, with every expected output produced by running the reference solution. Add problems there and run `npm run seed:questions`.

## Tech Stack

### Frontend
- React 19 with TypeScript
- Vite (build tool)
- Tailwind CSS (styling via inline classes)
- Lucide React (icons)
- Google Gemini AI SDK
- ElevenLabs SDK (voice features)

### Backend
- Node.js with Express
- MongoDB with Mongoose
- JWT Authentication
- bcryptjs (password hashing)

## Project Structure

```
tila-ai/
â”œâ”€â”€ components/           # React components
â”‚   â”œâ”€â”€ ChatArea.tsx     # AI chat interface
â”‚   â”œâ”€â”€ CodeEditor.tsx   # Code editor component
â”‚   â”œâ”€â”€ LandingPage.tsx  # Landing/welcome page
â”‚   â”œâ”€â”€ Notebook.tsx     # Snippets library
â”‚   â”œâ”€â”€ Sidebar.tsx      # Navigation sidebar
â”‚   â””â”€â”€ SidebarIntegrated.tsx
â”œâ”€â”€ services/            # Frontend services
â”‚   â”œâ”€â”€ apiService.ts    # Backend API client
â”‚   â”œâ”€â”€ geminiService.ts # Google Gemini AI integration
â”‚   â”œâ”€â”€ elevenLabsService.ts # Voice AI integration
â”‚   â””â”€â”€ audioUtils.ts    # Audio processing utilities
â”œâ”€â”€ server/              # Backend server
â”‚   â”œâ”€â”€ models/          # MongoDB schemas
â”‚   â”‚   â”œâ”€â”€ User.js
â”‚   â”‚   â”œâ”€â”€ Project.js
â”‚   â”‚   â”œâ”€â”€ Challenge.js
â”‚   â”‚   â”œâ”€â”€ ChatHistory.js
â”‚   â”‚   â”œâ”€â”€ ChatSession.js
â”‚   â”‚   â”œâ”€â”€ CommunityPost.js
â”‚   â”‚   â”œâ”€â”€ Roadmap.js
â”‚   â”‚   â””â”€â”€ Snippet.js
â”‚   â”œâ”€â”€ routes/          # API routes
â”‚   â”‚   â”œâ”€â”€ auth.js      # Authentication
â”‚   â”‚   â”œâ”€â”€ projects.js  # User projects
â”‚   â”‚   â”œâ”€â”€ challenges.js # Coding challenges
â”‚   â”‚   â”œâ”€â”€ chats.js     # Chat sessions
â”‚   â”‚   â”œâ”€â”€ chatHistory.js
â”‚   â”‚   â”œâ”€â”€ community.js # Community posts
â”‚   â”‚   â”œâ”€â”€ roadmaps.js  # Learning roadmaps
â”‚   â”‚   â””â”€â”€ snippets.js  # Code snippets
â”‚   â”œâ”€â”€ middleware/      # Express middleware
â”‚   â”œâ”€â”€ server.js        # Express app entry
â”‚   â”œâ”€â”€ package.json
â”‚   â””â”€â”€ .env             # Backend environment variables
â”œâ”€â”€ App.tsx              # Main React application
â”œâ”€â”€ index.tsx            # React entry point
â”œâ”€â”€ types.ts             # TypeScript type definitions
â”œâ”€â”€ index.html           # HTML template
â”œâ”€â”€ vite.config.ts       # Vite configuration
â”œâ”€â”€ tsconfig.json        # TypeScript configuration
â”œâ”€â”€ package.json         # Frontend dependencies
â”œâ”€â”€ .env.local           # Frontend environment variables
â”œâ”€â”€ .env.example         # Frontend env template
â””â”€â”€ README.md            # This file
```

## Getting Started

### Prerequisites

- Node.js 18+ 
- npm or yarn
- MongoDB Atlas account (or local MongoDB)
- Google Gemini API key
- ElevenLabs API key (optional, for voice features)

### Installation

1. **Clone the repository**
   ```bash
   git clone <repository-url>
   cd tila-ai
   ```

2. **Install frontend dependencies**
   ```bash
   npm install
   ```

3. **Install backend dependencies**
   ```bash
   cd server
   npm install
   cd ..
   ```

4. **Configure environment variables**

   Frontend (`.env.local`):
   ```bash
   cp .env.example .env.local
   ```
   Edit `.env.local`. Everything prefixed `VITE_` is public, so it must not contain API keys:
   ```env
   VITE_API_URL=http://localhost:5000/api
   VITE_ELEVENLABS_AGENT_ID=your_agent_id
   ```

   Backend (`server/.env`):
   ```bash
   cp server/.env.example server/.env
   ```
   Edit `server/.env`. All secrets and AI keys live here:
   ```env
   PORT=5000
   MONGODB_URI=your_mongodb_connection_string
   JWT_SECRET=at_least_32_random_characters
   CORS_ORIGIN=http://localhost:3000,http://localhost:5173
   GEMINI_API_KEY=your_gemini_api_key
   ELEVENLABS_API_KEY=your_elevenlabs_key
   ```

### Running Locally

1. **Start the backend server**
   ```bash
   cd server
   npm run dev
   ```
   Server runs on http://localhost:5000

2. **Start the frontend** (in a new terminal)
   ```bash
   npm run dev
   ```
   Frontend runs on http://localhost:5173

### Quick Start Scripts (Windows)

```bash
# Start backend
start-backend.bat

# Start frontend
start-frontend.bat
```

## API Endpoints

### Authentication
- `POST /api/auth/register` - Register new user
- `POST /api/auth/login` - User login
- `GET /api/auth/me` - Get current user

### Projects
- `GET /api/projects` - List user projects
- `POST /api/projects` - Create project
- `PUT /api/projects/:id` - Update project
- `DELETE /api/projects/:id` - Delete project

### Challenges
- `GET /api/challenges` - List challenges
- `GET /api/challenges/topic/:topic` - Get by topic
- `POST /api/challenges` - Create challenge
- `POST /api/challenges/:id/complete` - Mark complete

### Snippets
- `GET /api/snippets` - List snippets
- `POST /api/snippets` - Create snippet
- `PUT /api/snippets/:id` - Update snippet
- `DELETE /api/snippets/:id` - Delete snippet

### Community
- `GET /api/community` - List posts
- `POST /api/community` - Create post
- `POST /api/community/:id/like` - Like post
- `POST /api/community/:id/fork` - Fork post

### Roadmaps
- `GET /api/roadmaps` - List roadmaps
- `POST /api/roadmaps` - Create roadmap
- `PUT /api/roadmaps/:id/nodes/:nodeId` - Update node status

## Deployment

Step-by-step production guide (MongoDB Atlas, Render backend, Vercel frontend, onlinecompiler.io, Gemini): see [DEPLOYMENT.md](DEPLOYMENT.md).

All environment variables are documented in [`.env.example`](.env.example) (frontend) and [`server/.env.example`](server/.env.example) (backend).

## License

MIT
