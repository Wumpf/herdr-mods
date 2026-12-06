import { Buffer } from "buffer";

const searches = {
  review: "review-requested:@me",
  mine: "author:@me",
  involved: "involves:@me -author:@me -review-requested:@me",
  reviewed: "reviewed-by:@me -author:@me",
};

export function prArgs(repo) {
  if (repo && !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw Error("Invalid GitHub repository");
  const fields = `nodes { ... on PullRequest { number title url updatedAt isDraft headRefName
    isCrossRepository reviewDecision repository { nameWithOwner }
    commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } } }`;
  const names = Object.keys(searches);
  const vars = names.map((name) => "$" + name + ":String!").join(",");
  const body = names
    .map((name) => `${name}:search(query:$${name},type:ISSUE,first:100){${fields}}`)
    .join(" ");
  const args = ["api", "graphql", "-f", `query=query(${vars}){${body}}`.replace(/\s+/g, " ")];
  for (const [name, filters] of Object.entries(searches))
    args.push(
      "-f",
      `${name}=is:pr is:open ${repo ? "repo:" + repo + " " : ""}${filters} archived:false sort:updated-desc`,
    );
  return args;
}

export const accountArgs = [
  "auth",
  "status",
  "--json",
  "hosts",
  "--jq",
  '.hosts["github.com"] | sort_by(.active | not) | .[].login',
];

// Herdr exec cannot set a child's environment. Only a pinned account needs a
// helper: its token must never pass through mod JS, argv, or shared state.
const withUserWindows = (payload) => `
  $ErrorActionPreference = 'Stop'
  $p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${payload}')) | ConvertFrom-Json
  $gh = (Get-Command gh.exe -CommandType Application).Source
  $env:GH_TOKEN = & $gh auth token --hostname github.com --user $p.login
  if ($LASTEXITCODE -ne 0 -or !$env:GH_TOKEN) { [Console]::Error.WriteLine('No such gh login'); exit 126 }
  [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
  $arguments = $p.arguments
  & $gh @arguments
  exit $LASTEXITCODE`;

const withUserUnix = `
  my ($gh, $login) = splice @ARGV, 0, 2;
  open my $token, '-|', $gh, 'auth', 'token', '--hostname', 'github.com', '--user', $login or die "Cannot start gh";
  chomp(my $value = <$token> // '');
  close $token && length $value or die "No such gh login";
  $ENV{GH_TOKEN} = $value;
  exec {$gh} $gh, @ARGV or die "Cannot start gh";
`;

export function githubClient(exec, os) {
  let macPath;
  async function program() {
    if (os !== "darwin" && os !== "macos") return "gh";
    if (macPath) return macPath;
    // The Finder-launched app may not inherit Homebrew's PATH. Probe before
    // running the real command: a failed checkout must not be retried.
    for (const path of ["gh", "/opt/homebrew/bin/gh", "/usr/local/bin/gh"]) {
      try {
        if ((await exec(path, ["--version"])).code === 0) return (macPath = path);
      } catch {}
    }
    throw Error("gh not found");
  }
  return async (args, login = "", options) => {
    const gh = await program();
    if (!login) return exec(gh, args, options);
    if (os === "win32" || os === "windows") {
      const payload = Buffer.from(JSON.stringify({ login, arguments: args })).toString("base64");
      return exec(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", withUserWindows(payload)],
        options,
      );
    }
    return exec("/usr/bin/perl", ["-e", withUserUnix, "--", gh, login, ...args], options);
  };
}
