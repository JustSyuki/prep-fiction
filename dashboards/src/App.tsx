import { useMemo } from "react";
import { AgentInterface, createTheme, fetchLLM, useOpenuiCloudStorage, vercelAIAdapter, vercelAIMessageFormat } from "@openuidev/react-ui";
import { OpenUICloudProvider } from "@openuidev/react-ui/cloud";
import { defineLiveArtifactRenderer } from "@openuidev/react-ui/cloud/agent-interface";
import { library } from "@openuidev/dashboard-library";

const llm = fetchLLM({
  url: "/api/chat",
  streamAdapter: vercelAIAdapter(),
  messageFormat: vercelAIMessageFormat,
});

const dashboardArtifactRenderer = defineLiveArtifactRenderer({
  library,
  interpreter: { url: "/api/interpreter" },
  label: "Dashboard",
});

// Mêmes couleurs que l'appli (variables CSS de styles.css / css/app.css).
const appTheme = createTheme({
  background: "var(--bg)",
  foreground: "var(--surface)",
  popoverBackground: "var(--surface)",
  invertedBackground: "var(--ink)",
  textNeutralPrimary: "var(--text)",
  textNeutralSecondary: "var(--text2)",
  textNeutralTertiary: "var(--text3)",
  textAccentPrimary: "var(--on-accent)",
  textAccentSecondary: "color-mix(in srgb, var(--on-accent) 62%, transparent)",
  textAccentTertiary: "color-mix(in srgb, var(--on-accent) 40%, transparent)",
  interactiveAccentDefault: "var(--accent)",
  interactiveAccentHover: "color-mix(in srgb, var(--accent) 86%, #000)",
  interactiveAccentPressed: "color-mix(in srgb, var(--accent) 76%, #000)",
  interactiveAccentDisabled: "color-mix(in srgb, var(--accent) 45%, transparent)",
  borderDefault: "var(--line)",
  borderInteractive: "color-mix(in srgb, var(--text) 12%, transparent)",
  borderInteractiveEmphasis: "color-mix(in srgb, var(--text) 28%, transparent)",
  borderAccent: "color-mix(in srgb, var(--accent) 35%, transparent)",
  borderAccentEmphasis: "var(--accent)",
  chatUserResponseBg: "var(--accent)",
  chatUserResponseText: "var(--on-accent)",
  highlightSubtle: "color-mix(in srgb, var(--text) 3%, transparent)",
  highlight: "var(--fill)",
  highlightStrong: "var(--fill2)",
  radiusM: "14px",
  radiusL: "16px",
  radiusXl: "18px",
  radius2xl: "22px",
});

const agentTheme = {
  mode: document.documentElement.dataset.dark === "1" ? ("dark" as const) : ("light" as const),
  lightTheme: appTheme,
  darkTheme: appTheme,
};

const starters = [
  {
    displayText: "Cuisines et coûts",
    prompt: "Build a dashboard of recipe costs and nutrition by cuisine, for someone planning monthly meal prep on a budget.",
  },
  {
    displayText: "Protéines par euro",
    prompt: "Build a dashboard of the recipes with the best protein per euro, for a household that wants cheap high-protein meals.",
  },
  {
    displayText: "Magasins",
    prompt: "Build a dashboard comparing the stores by price index and average recipe cost, for a budget-conscious shopper.",
  },
];

export function App() {
  const renderers = useMemo(() => [dashboardArtifactRenderer], []);
  const storage = useOpenuiCloudStorage({ token: "/api/frontend-token" });
  return (
    <OpenUICloudProvider token="/api/frontend-token">
      <div className="pf-dash">
        <div style={{ height: "100%" }}>
          <AgentInterface
            llm={llm}
            storage={storage}
            artifactRenderers={renderers}
            agentName="Prep Fiction IA"
            logoUrl="/icon.svg"
            theme={agentTheme}
            starters={starters}
          />
        </div>
      </div>
    </OpenUICloudProvider>
  );
}
