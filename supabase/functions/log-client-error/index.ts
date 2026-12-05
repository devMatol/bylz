import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { handleLogClientErrorRequest } from "../_shared/client-error-handler.ts";

Deno.serve((req: Request) => handleLogClientErrorRequest(req));
