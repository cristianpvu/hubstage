import type { NextConfig } from "next";

const config: NextConfig = {
  // node:sqlite e un modul nativ din Node; rămâne pe server, nu intră în bundle.
  serverExternalPackages: [],
};

export default config;
