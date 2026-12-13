import type { NextConfig } from "next";

const config: NextConfig = {
  // node:sqlite e un modul nativ din Node; rămâne pe server, nu intră în bundle.
  // exceljs se încarcă din node_modules la rulare: dependența lui unzipper cere opțional @aws-sdk/client-s3
  // (doar pentru arhive din S3, pe care nu le folosim), iar în bundle importul acela rupe build-ul.
  serverExternalPackages: ["exceljs"],
};

export default config;
