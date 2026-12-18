# Local setup and first run

The archive contains specifications, contracts and a standalone checker. There is no mobile project or HTTP service yet. Use the first command block now. All toolchain work below it is for implementation.

## Inspect this package

From the extracted DEPTH directory, with Python 3.10 or later and the two listed checker dependencies, use an isolated environment.

~~~shell
python -m venv .venv
~~~

On Windows PowerShell use the environment directly.

~~~powershell
.\.venv\Scripts\python.exe -m pip install -r contracts/requirements.txt
.\.venv\Scripts\python.exe contracts/check.py
~~~

On macOS or Linux use the corresponding interpreter path.

~~~shell
.venv/bin/python -m pip install -r contracts/requirements.txt
.venv/bin/python contracts/check.py
~~~

The checker uses in-memory SQLite. It makes no web requests. Python is an optional planning check and is not an application runtime dependency.

## Prepare the implementation

1. Follow the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for Rust, platform dependencies, Android Studio, supported SDK/NDK and Java. For Windows include the C++ toolchain and WebView2. Use Node LTS and pnpm for frontend development.
2. Create a Rust workspace and a separate React TypeScript Vite application through the [Tauri project guide](https://v2.tauri.app/start/create-project/). Place the client under apps/mobile. Keep existing documentation and contracts intact. Commit the generated lockfiles once verified.
3. From the generated mobile project, initialise Android with the Tauri CLI. Use the Android toolchain for a physical-device smoke test. On macOS install Xcode and the required Rust iOS targets, then initialise the iOS project and select the appropriate signing team.
4. Begin with the JSON fixtures and SQLite baseline. Test one complete reading flow without a model or server. Then implement the offline operator and Rust service against the same contract.
5. Use a trusted development HTTPS origin reachable by the device. A phone's localhost is the phone itself. Do not weaken production TLS or ship test credentials. Use separate debug capabilities.

## Intended developer commands after scaffolding

~~~shell
pnpm tauri info
pnpm tauri android init
pnpm tauri android dev
~~~

Use the iOS equivalents only on macOS with Xcode. Verify exact commands against the pinned CLI. Initialise each platform once. Check in the generated configuration without local signing secrets.
