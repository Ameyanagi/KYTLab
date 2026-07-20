import React from "react";
import { createRoot } from "react-dom/client";

import { PortalApp } from "./Portal";

import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <PortalApp />
  </React.StrictMode>,
);
