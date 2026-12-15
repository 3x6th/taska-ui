import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { productRouteUrl } from "../lib/basePaths";
import "../styles.css";
import "./welcome.css";
import { WelcomePage } from "./WelcomePage";

/**
 * The landing's entry (TAS-611, vite.welcome.config.ts): no router, no query
 * client and no server. The built page already holds its markup and is
 * hydrated; a dev server's `#root` is empty and is drawn here.
 */
const root = document.getElementById("root")!;
const page = (
  <StrictMode>
    <WelcomePage startUrl={productRouteUrl("/login", import.meta.env)} />
  </StrictMode>
);

if (root.hasChildNodes()) hydrateRoot(root, page);
else createRoot(root).render(page);
