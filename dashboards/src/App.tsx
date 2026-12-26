import { useMemo } from "react";
import { AgentInterface, fetchLLM, useOpenuiCloudStorage, vercelAIAdapter, vercelAIMessageFormat } from "@openuidev/react-ui";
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
      <div style={{ height: "100dvh" }}>
        <AgentInterface
          llm={llm}
          storage={storage}
          artifactRenderers={renderers}
          agentName="Prep Fiction Dashboards"
          starters={starters}
        />
      </div>
    </OpenUICloudProvider>
  );
}
