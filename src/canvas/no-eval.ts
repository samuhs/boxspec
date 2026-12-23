import { z } from "zod";

// Zod speeds up its checks with generated code, which the security policy of the page forbids.
// This must run before the format is defined, so it is the first import of the page.
z.config({ jitless: true });
