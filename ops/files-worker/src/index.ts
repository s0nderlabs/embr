// Worker entry for embr-files (see handler.ts for the routes and rules).
import { handle, type Env } from "./handler";

export default {
  fetch(req: Request, env: Env): Promise<Response> {
    return handle(req, env);
  },
};
