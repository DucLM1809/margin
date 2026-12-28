import { z } from "zod";

// The Content-Security-Policy (vercel.json) refuses eval; without this, zod
// tries it as the first schema is made, and the browser reports a violation.
// main.tsx imports this first, before any module that makes one.
z.config({ jitless: true });
