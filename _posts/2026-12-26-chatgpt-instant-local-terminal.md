---
layout: post
title: I Ran Out of Codex Usage. I Still Wanted a Terminal.
permalink: /chatgpt-instant-local-terminal/
description: "Getting ChatGPT Instant to read, write, and execute commands on my Mac after exhausting my shared usage allowance."
comments: true
---

I ran out of Codex usage while working on a project. I could still talk to ChatGPT in Instant mode, but I wanted to do more than talk about code. I wanted it to open my files, run commands, make changes, and check its work on the Mac sitting in front of me.

I didn't particularly care how it got there. SSH, HTTP, MCP, a terminal bridge: any of those would have been fine. The important thing was that I didn't have to spend the rest of the evening copying commands out of a chat window and pasting the results back in.

## The MCP server running on my Mac

I'm using [flrngel/local-mcp-server](https://github.com/flrngel/local-mcp-server), a Node.js MCP server that exposes shell execution, working-directory inspection, and file uploads. My installed package reports version 1.0.0. The working directory is set with `MCP_CWD`.

The initial local configuration looked like this (substitute your own absolute workspace path):

```json
{
  "mcpServers": {
    "realmachine": {
      "command": "npx",
      "args": ["-y", "github:flrngel/local-mcp-server"],
      "env": {
        "MCP_CWD": "/Users/YOU/git/crankreader"
      }
    }
  }
}
```

I verified tool discovery independently using the MCP Inspector. On my Mac, Node is managed by fnm, so I used its absolute executable path rather than relying on an interactive shell's PATH:

```sh
/usr/bin/env MCP_CWD="$HOME/git/crankreader" \
  /opt/homebrew/bin/fnm exec --using=default \
  npx -y @modelcontextprotocol/inspector@1 --cli --method tools/list \
  /opt/homebrew/bin/fnm exec --using=default \
  npx -y github:flrngel/local-mcp-server
```

The Inspector confirmed the server exposed the tools. That proved the local MCP process worked, not that ChatGPT's web interface could reach it.

## Wiring it into ChatGPT Business

The important distinction was between a local Codex plugin and a workspace app that ChatGPT can access remotely. I was using the ChatGPT web interface in a Business workspace. My initial local plugin configuration was not sufficient to establish that connection.

The working setup uses OpenAI's `tunnel-client`, installed on my Mac through Homebrew (version 0.0.23 at the time of this test). It connects a local stdio MCP process to the OpenAI control plane over an outbound tunnel. No public DNS record or inbound SSH port is needed for this setup.

The relevant setup surfaces are:

- [OpenAI Platform tunnels](https://platform.openai.com/settings/organization/tunnels): create or select a tunnel.
- [Runtime API keys](https://platform.openai.com/settings/organization/api-keys): create a runtime credential with Tunnels Read and Use permissions.
- [ChatGPT app settings](https://chatgpt.com/#settings/Connectors): configure the custom app in the intended workspace and select the tunnel.

According to the installed client's help, creating or managing tunnels requires Tunnels Read and Manage permissions; admin-key creation has its own permission requirement. The runtime daemon does not need an admin key. The user selecting the tunnel in ChatGPT also needs Tunnels Use. These are Platform permissions, separate from the ChatGPT workspace's app controls. I used a Business workspace, but I haven't established whether Business is strictly required or which other plans support this configuration.

### The actual tunnel configuration

My working profile is `~/.config/tunnel-client/realmachine.yaml`. Rather than launch the server through npx on every startup, it points directly to an installed Node entry point. The following is an excerpt of the actual profile, with credentials omitted and my home directory generalized:

```yaml
config_version: 1
control_plane:
  tunnel_id: "<your tunnel ID>"
  api_key: "<your runtime credential>"
health:
  listen_addr: "127.0.0.1:8080"
mcp:
  commands:
    - channel: main
      command: "/usr/bin/env MCP_CWD=/Users/YOU/git/crankreader /opt/homebrew/bin/fnm exec --using=default node /Users/YOU/.config/tunnel-client/realmachine-server/node_modules/local-mcp-server/dist/index.js"
```

This is not the entire generated profile. Use the client's initialization command to generate a profile appropriate to your organization, and retain its other settings. Keep real credentials out of source control and use supported secret references where possible.

The server entry point above exists on my machine. For a fresh installation, an example way to install the package at that location is:

```sh
mkdir -p "$HOME/.config/tunnel-client/realmachine-server"
npm install --prefix "$HOME/.config/tunnel-client/realmachine-server" \
  github:flrngel/local-mcp-server
```

That installation command is a suggested reproduction step, not a recorded replay of my original installation. For a reproducible deployment, review the source and pin a trusted revision.

The client documents a local stdio starter profile and these validation and foreground startup commands:

```sh
tunnel-client help quickstart
tunnel-client doctor --profile realmachine --explain
tunnel-client run --profile realmachine
```

Once the profile is configured and running, check the local health endpoints:

```sh
curl -fsS http://127.0.0.1:8080/healthz
curl -fsS http://127.0.0.1:8080/readyz
```

Both returned HTTP 200 on my running setup. I also verified that the tunnel-client process was running. I did not restart it to reconstruct the setup from scratch.

In ChatGPT, the app that ultimately worked was named `realmachine-tunnel`. Its shell, directory, and upload tools were visible in the conversation. The earlier local-personal plugin and the workspace tunnel app were not interchangeable in my tests. I cannot yet identify the precise registration or permission change that made the latter available in Instant.

## Trying everything else

First I tested outbound networking from ChatGPT's Python environment. DNS and direct TCP connectivity failed in my tests. That ruled out a straightforward network client from that environment.

Web browsing was more promising. ChatGPT could retrieve pages from my GitHub Pages site at algoplay.com. But retrieving a static page isn't the same thing as communicating with a running process. I tried temporary Cloudflare tunnels, a custom subdomain, and HTTP endpoints that returned randomly generated UUIDs. I wanted to distinguish fresh requests from cached responses and see whether query parameters could carry a message.

The tunnel tests failed, and I never established a reliable HTTP command channel. By then I was spending more time trying to connect the AI to my computer than working on the project I had originally opened Codex for.

## Then MCP just worked

In another Instant conversation, I explained the goal again. ChatGPT discovered the three tools on my MCP server and called the shell tool with `pwd`.

This time it returned a real result:

```json
{
  "ok": true,
  "exit_code": 0,
  "stdout": "/Users/josephgardner/git/crankreader\n",
  "stderr": "",
  "duration_ms": 49
}
```

That's an excerpt of the actual response. The full response also included execution timestamps and the working directory.

A second call ran `uname -sm`, `date -u`, `uuidgen`, and `git status --short --branch`. It identified my ARM64 Mac, generated a fresh UUID, and reported the state of my local Git repository. The reported command duration was 95 milliseconds, not including the time spent communicating with ChatGPT.

I was still in Instant. My shared usage allowance was still exhausted. I hadn't set up a new SSH server or finished building an HTTP bridge.

## The test you're reading

I asked ChatGPT to write a blog post in `~/git/josephgardner.github.io`, the repository for this site.

It inspected the repository, read an existing Jekyll post to understand the formatting, created a new Markdown file, and verified that Git saw it. When it went to write the file, ChatGPT showed me a permission dialog describing the proposed operation and asking whether I wanted to allow it.

Then I asked it to rewrite the post to make it more interesting. It read the first draft and replaced it with this one.

That's a more useful test than `pwd`. It demonstrates the basic development loop: inspect, understand, modify, verify, and iterate. The computer doing the work is my Mac, not a remote sandbox.

## Verifying the connection in Instant

After selecting the workspace app, I used this simple prompt:

> Call the realmachine shell tool with command exactly `pwd`. Return the actual tool response, or report the error. Do not infer the result.

The useful checks are actual tool execution, an exit code, fresh timestamps, and a subsequent independent command. Tool discovery alone is not sufficient. The file creation and rewrite described above are stronger end-to-end tests.

I still don't know why the app started working in Instant or whether the result survives every new conversation. This is an observed working configuration, not a guarantee about plan entitlements. I haven't tested a persistent interactive shell either.

One important security detail: `MCP_CWD` sets the starting directory, not a filesystem sandbox. This experiment deliberately accessed a second repository. Use a dedicated restricted account or OS-level isolation if you need a hard boundary, and review approval prompts before allowing writes or destructive commands.

For now, I can keep working without copying commands or this blog post into my editor.
