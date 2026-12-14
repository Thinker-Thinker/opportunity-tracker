/**
 * Hosted MySQL services such as TiDB Serverless require TLS. mysql2 does not turn TLS on from a URL flag,
 * so a URL with ?ssl=true (or sslaccept=strict) is converted into a connection config with TLS enabled.
 */
export function mysqlConnectionConfig(databaseUrl: string) {
  const url = new URL(databaseUrl);
  const sslFlag = url.searchParams.get("ssl") ?? url.searchParams.get("sslaccept");
  const wantsTls = sslFlag !== null && sslFlag !== "false" && sslFlag !== "0";
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ""),
    ...(wantsTls ? { ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true } } : {}),
  };
}
