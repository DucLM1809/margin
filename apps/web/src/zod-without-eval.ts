import { z } from "zod";

// zod tries eval when the first object schema is made, which the Content-Security-Policy reports, so main.tsx imports this first.
z.config({ jitless: true });
