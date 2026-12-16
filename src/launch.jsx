import React from "react";
import ReactDOM from "react-dom/client";

// Starts the newest app version automatically: AppV2.jsx, AppV3.jsx, AppV4.jsx ...
// To ship an update, add a new AppV<number>.jsx; nothing else needs to change.
// If something goes wrong, the error is shown on screen instead of a blank white page.

function showProblem(title, detail) {
  const root = document.getElementById("root");
  if (!root) return;
  root.innerHTML = "";
  const box = document.createElement("div");
  box.style.cssText = "font-family:monospace;padding:20px;color:#14140f;background:#FFD400;min-height:100vh;box-sizing:border-box;white-space:pre-wrap;word-break:break-word;font-size:13px";
  box.textContent = `${title}\n\n${detail}`;
  root.appendChild(box);
}

class Guard extends React.Component {
  constructor(p) {
    super(p);
    this.state = { err: null };
  }
  static getDerivedStateFromError(err) {
    return { err };
  }
  render() {
    if (this.state.err) {
      const e = this.state.err;
      return (
        <div style={{ fontFamily: "monospace", padding: 20, background: "#FFD400", color: "#14140f", minHeight: "100vh", boxSizing: "border-box", whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 13 }}>
          {`ToonVault hit a problem.\n\n${(e && e.stack) || e}`}
        </div>
      );
    }
    return this.props.children;
  }
}

try {
  const versions = import.meta.glob("./AppV*.jsx", { eager: true });
  const latest = Object.keys(versions)
    .map((k) => ({ k, n: parseInt((k.match(/AppV(\d+)\.jsx$/) || [])[1], 10) }))
    .filter((v) => !Number.isNaN(v.n))
    .sort((a, b) => b.n - a.n)[0];
  if (!latest) {
    showProblem("No app file found.", "The src folder has no AppV<number>.jsx (for example AppV7.jsx). Upload it to src and rebuild.");
  } else {
    const App = versions[latest.k].default;
    document.documentElement.dataset.appVersion = String(latest.n);
    ReactDOM.createRoot(document.getElementById("root")).render(
      <React.StrictMode>
        <Guard>
          <App />
        </Guard>
      </React.StrictMode>
    );
  }
} catch (e) {
  showProblem("ToonVault couldn't start.", (e && e.stack) || String(e));
}

window.addEventListener("error", (ev) => {
  const root = document.getElementById("root");
  if (root && !root.children.length) showProblem("ToonVault couldn't start.", (ev.error && ev.error.stack) || ev.message);
});
