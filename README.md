# Syntra
Syntra is a modern audio and video meeting management application designed to make scheduling, joining, and recording meetings effortless. Built with a focus on efficiency, security, and user experience,

## Features
- **Instant Meetings:** Start meetings on the fly with just one click.
- **Join Meetings:** Easily join via invitation links.
- **Schedule Meetings:** Plan and organize meetings ahead of time.
- **View Recordings:** Access and manage past meeting recordings.

## Tech Stack
- **Framework:** Next.js
- **Styling:** Tailwind CSS, Shadcn
- **In-App Video & Audio:** Stream
- **Authentication:** Clerk Auth, Clerk Organizations (workspaces)
- **Database:** PostgreSQL via Drizzle ORM (Neon in staging/production; local Postgres in dev, see below)


## Getting Started

## Installation  

### Prerequisites  
- Node.js and **pnpm** installed on your machine.
- A PostgreSQL database (any will do -- a local install, or a free hosted one like Neon or Supabase).
- An account with **Stream** and **Clerk Auth** for API configuration.  

### Steps  
1. Clone the repository:  
   ```bash  
   git clone https://github.com/yourusername/syntra.git  
   ```  
2. Navigate to the project directory:  
   ```bash  
   cd syntra  
   ```  
3. Install dependencies:  
   ```bash  
   pnpm install
   ```  
4. Configure environment variables:  
   - Create a `.env.local` file in the root directory.  
   - Add the following variables:  
     ```env  
     NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=<your-clerk-publishable-key>  
     CLERK_SECRET_KEY=<your-clerk-secret-key>
     NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in
     NEXT_PUBLIC_CLERK_SIGN_UP_URL=/sign-up
     NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL=/dashboard
     NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL=/dashboard  
     NEXT_PUBLIC_STREAM_API_KEY=<your-stream-api-key>  
     STREAM_SECRET_KEY=<your-stream-secret>
     NEXT_PUBLIC_BASE_URL=http://localhost:3000  
     DATABASE_URL=postgres://user:password@host:5432/dbname
     ```  
5. Apply migrations to your database:
   ```bash
   pnpm db:migrate
   ```
   (`pnpm db:generate` creates a new migration after a schema change in `lib/db/schema/`; `pnpm db:studio` opens Drizzle Studio to browse the database.)

6. Start the development server:  
   ```bash  
   pnpm dev
   ```  

## Usage  
1. **Start Instant Meetings**: Launch the app and click "New Meeting."  
2. **Join Meetings**: Paste the invitation link into the "Join Meeting" field.  
3. **Schedule Meetings**: Use the "Schedule Meeting" feature to plan ahead.  
4. **View Recordings**: Navigate to "View Recordings" to revisit past meetings.  

## Contributing  
Contributions are welcome! To contribute:  
1. Fork the repository.  
2. Create a feature branch:  
   ```bash  
   git checkout -b feature-name  
   ```  
3. Commit your changes:  
   ```bash  
   git commit -m "Add feature description"  
   ```  
4. Push to your branch:  
   ```bash  
   git push origin feature-name  
   ```  
5. Open a Pull Request.  

## License  
This project is licensed under the [MIT License](LICENSE).  
