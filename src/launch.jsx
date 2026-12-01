import React from "react";
import ReactDOM from "react-dom/client";

// Starts the newest app version automatically: AppV2.jsx, AppV3.jsx, AppV4.jsx ...
// To ship an update, add a new AppV<number>.jsx; nothing else needs to change.
const versions = import.meta.glob("./AppV*.jsx", { eager: true });
const latest = Object.keys(versions)
  .map((k) => ({ k, n: parseInt((k.match(/AppV(\d+)\.jsx$/) || [])[1], 10) }))
  .filter((v) => !Number.isNaN(v.n))
  .sort((a, b) => b.n - a.n)[0];
const App = versions[latest.k].default;
document.documentElement.dataset.appVersion = String(latest.n);

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
