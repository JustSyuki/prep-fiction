import { createRoot } from "react-dom/client";
import { App } from "./App";
import "@openuidev/react-ui/styles/index.css";
import "./styles.css";

createRoot(document.getElementById("root")!).render(<App />);
