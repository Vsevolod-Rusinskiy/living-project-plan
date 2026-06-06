import { createWebApp } from "./web/app.js";

const port = Number(process.env.PORT ?? 3000);
const app = createWebApp();

app.listen(port, "127.0.0.1", () => {
  console.log(`Living Project Plan web UI: http://localhost:${port}`);
});
