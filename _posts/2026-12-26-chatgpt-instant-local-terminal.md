---
layout: post
title: Giving ChatGPT Instant a Terminal—Without Giving It My Mac
permalink: /chatgpt-instant-local-terminal/
description: "How I connected ChatGPT Instant to a real Mac terminal, then rebuilt the setup around a restricted macOS account."
image: /public/images/chatgpt-instant-terminal/hero-banner.svg
image_type: image/svg+xml
image_alt: "ChatGPT Instant connected through an outbound tunnel to a restricted Mac AI development account"
image_width: 1200
image_height: 630
hero: true
hero_eyebrow: "Field Notes · RealMachine"
hero_dek: "Getting ChatGPT Instant onto a real Mac — without handing over the keys."
hero_image: /public/images/chatgpt-instant-terminal/hero-banner.svg
hero_image_alt: "ChatGPT, outbound tunnel, and isolated aiagent Mac workspace"
comments: true
---

I ran out of Codex usage while working on a project. I could still talk to ChatGPT in Instant mode, but I wanted to do more than talk about code. I wanted it to open files, run commands, make changes, run tests, and check its work on the Mac sitting in front of me.

I didn't particularly care how it got there. SSH, HTTP, MCP, a terminal bridge: any of those would have been fine. The important thing was not having to spend the rest of the evening copying commands out of a chat window and pasting results back in.

What started as a connectivity experiment turned into something more interesting: a small, native macOS development environment for an AI agent, with its own user account, workspace, GitHub access, and explicit security boundaries.

## First, get a terminal across the tunnel

I was already experimenting with a Node.js Model Context Protocol server: [flrngel/local-mcp-server](https://github.com/flrngel/local-mcp-server). It exposes shell execution and file upload over MCP stdio. Its workspace root is configured with `MCP_CWD`.

The server worked locally and I could discover its tools with the MCP Inspector. That proved the process itself worked; it did not prove that ChatGPT's web interface could reach it.

The missing piece was OpenAI's `tunnel-client`. It connects a local or private MCP server to the OpenAI control plane over an outbound tunnel. The tunnel client runs locally; the MCP server is launched as a stdio child process. This meant I did not need to expose an inbound SSH port or build a public HTTP command endpoint.

The relevant setup surfaces were the [OpenAI Platform tunnel settings](https://platform.openai.com/settings/organization/tunnels), [runtime API keys](https://platform.openai.com/settings/organization/api-keys), and [ChatGPT connector settings](https://chatgpt.com/#settings/Connectors). The runtime credential needs the tunnel permissions required by the client; tunnel administration and runtime use are separate privileges. The exact workspace and plan requirements should be checked against the current product documentation rather than inferred from this one setup.

The request path is shown below. The tunnel client and MCP server are separate local processes with different jobs.

![Connection flow from ChatGPT through the OpenAI tunnel and local tunnel client to the restricted MCP server.](/public/images/chatgpt-instant-terminal/connection-flow.svg)

The app that ultimately appeared in my ChatGPT Business workspace was named `realmachine-tunnel`. In Instant, I asked it to run `pwd`. It returned the actual working directory, exit code, output, and timestamps. Follow-up commands identified the Mac as Darwin on ARM64 and inspected a Git repository. Then I asked it to create a post in this Jekyll repository. It read an existing post, wrote a new Markdown file, checked Git status, and later revised the post in place.

That was the first satisfying end-to-end loop: inspect, understand, edit, verify, repeat. It was also the moment I realized how much authority I had handed over.

## The first setup was too powerful

Initially, the MCP server ran as my everyday macOS user. `MCP_CWD` set the starting directory, but it was not a filesystem sandbox. A shell launched as my account could potentially reach files and credentials available to that account, even when the command started in one project directory.

The tunnel itself was not the main issue. The process on the other end had too much authority. SSH or HTTP would not have fixed that. I needed to change the operating-system identity running the shell.

## Give the agent its own Mac account

I created a separate standard macOS user for the agent. Its account name and numeric UID are omitted here. It is not an administrator and has its own home directory and development workspace:

```text
~/
├── .local/
│   ├── bin/
│   ├── mcp-server/
│   └── share/fnm/
└── git/       # isolated working copies
```

Account names and machine-specific paths are generalized here; the dedicated account is referred to simply as the agent account.

I tightened the permissions on my personal home directory and, with the other local user's approval, on the other household account's home directory too. Live checks from the agent account confirmed that neither personal home directory, the personal SSH directory, or the personal tunnel configuration could be traversed.

The MCP server now runs as `aiagent`, not as my administrator account. A root-owned launcher starts that one fixed executable as the restricted user, with a deliberately small environment. The personal account owns the tunnel process and its runtime credential; the child MCP process does not receive the tunnel API key.

![RealMachine trust boundaries: ChatGPT connects through the tunnel in the personal account, which launches the MCP server under the separate aiagent account.](/public/images/chatgpt-instant-terminal/architecture.svg)

The account separation is summarized here.

![Separate personal and agent macOS identities, with the tunnel credential on the personal side and selected repositories on the agent side.](/public/images/chatgpt-instant-terminal/security-boundaries.svg)

This is still not a complete sandbox. The shell can do anything that the `aiagent` account itself is permitted to do, including access to permitted network services and modify its own files. macOS permissions reduce the blast radius; they do not make arbitrary shell execution harmless.

## Keep the credential on the tunnel side

The tunnel runtime key is stored in the personal account's login Keychain. The startup wrapper retrieves it at launch and starts `tunnel-client`. The key is not copied into the agent's home directory or passed to the MCP child process.

The agent has a separate GitHub fine-grained personal access token limited to selected repositories. Git's macOS Keychain helper initially tried to use a Keychain belonging to the personal account, which does not exist in the agent account. I configured the agent's Git credential helper explicitly and verified read/write access by creating and deleting a temporary test branch in each authorized repository.

There is an important trade-off here: the current Git credential store is a file protected by the agent account's filesystem permissions, not an encrypted credential broker. A compromised process running as `aiagent` could read that token. Its repository scope and expiration are therefore important, and a stronger broker remains desirable.

## Make the tunnel diagnostics private

The tunnel client's health server originally listened on `127.0.0.1:8080`. Loopback is not the same thing as private to one user: other local processes can often reach localhost too.

I moved the diagnostics interface to a Unix-domain socket inside the personal account's protected state directory:

```text
~/.local/state/realmachine/health.sock
```

After restarting the LaunchAgent, checks confirmed that the TCP listener on port 8080 was closed while the tunnel remained healthy. The agent can use the MCP connection without being given access to the personal account's Keychain or tunnel configuration.

## Patch and test the MCP server

The installed server was version 1.0.0 at upstream revision `c63a008f0550dc8e0f8c759c0f1de58fcb634b06`. An npm audit reported a high-severity advisory affecting the installed Zod dependency. I staged an update to Zod 4.6.6, pinned the upstream Git revision, and tested the candidate before replacing the agent's active package directory.

The staging tests covered MCP tool discovery, shell execution, environment overrides, file uploads, default overwrite denial, explicit overwrite, path traversal rejection, symlink-ancestor rejection, and metadata-only activity logging. The production dependency audit then reported zero known vulnerabilities. That is a package-audit result, not a claim that the whole system is vulnerability-free.

I also changed the server's activity logging so it records operation metadata rather than raw shell commands or file paths. Agent-side logs are not tamper-proof against a process running as the same user; stronger host-side audit protection is still a future improvement.

## A terminal that tells me what's happening

The little terminal dashboard grew out of wanting to see whether the tunnel was healthy without dumping raw logs or credentials. It reads the tunnel's health and metrics endpoints and displays status, uptime, polled command count, queue depth, and recorded mean latency. It refreshes in place rather than clearing the entire terminal, so it does not flicker, and it restores the terminal cursor when stopped.

![RealMachine terminal dashboard showing an online tunnel, private Unix socket transport, uptime, 160 polled commands, an empty queue, and recorded mean latency.](/public/images/chatgpt-instant-terminal/realmachine-dashboard.webp)

The dashboard is deliberately read-only. It is a status display, not an administration interface. This actual capture shows the tunnel online over its private Unix socket, with 160 commands polled and no commands waiting. The displayed 2,416.6 ms mean latency is a snapshot of the tunnel client’s recorded samples, not a benchmark or a guarantee of per-command response time.

## A real development workspace

The agent has independent working copies of several selected GitHub repositories, including web, language-tooling, infrastructure, and application projects. I am deliberately not listing repository names, owners, or URLs here.

GitHub write access was verified with temporary branches in the selected repositories. Those branches were removed after the test. No project source files were changed as part of environment setup.

I also checked representative project workflows. The observed baseline included passing JavaScript and language-tooling test suites, a Python application suite with 1,485 tests passing and 46 skipped, and a Go project whose static checks and build passed. One container-based integration suite could not run because the agent account intentionally lacks access to the personal Docker socket. Project names and identifying details are omitted.

The observed checks are summarized below.

![Repository verification results from the isolated workspace.](/public/images/chatgpt-instant-terminal/repository-checks.svg)

The Docker restriction is intentional. I did not grant the agent access to the personal Docker socket just to make one test suite run. That is a useful example of a boundary taking precedence over convenience.

## What remains unfinished

This is a working, evolving setup, not a packaged product or a security certification. I have not yet verified recovery after a full reboot, confirmed revocation of the previous runtime API key, or replaced the plaintext-but-permission-restricted Git credential store with a dedicated credential broker. The agent still has a general-purpose shell within its own account, and local shared resources and network access need continued review.

I also have not established why the MCP app became available in Instant after earlier failures, or whether the same behavior is guaranteed across every workspace, plan, or conversation. The experiment demonstrates what worked in this environment; it is not a promise about usage limits or plan entitlements.

The point was never to build a way around a usage meter. I wanted to keep using a capable conversational model for ordinary development work when a dedicated coding allowance was exhausted. Giving it a terminal made that possible. Giving that terminal a separate identity made the experiment much more responsible.

For now, I can keep working. And I don't have to copy and paste every command into my editor.
