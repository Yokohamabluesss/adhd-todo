# Maintain and release the Windows edition

[简体中文](#zh)

## Update a working copy

Start with `git status -sb` and `git remote -v`. Both editions are maintained on `main`, with the desktop-specific code in `windows/`. Review any local edits, then switch to `main` and run `git pull --ff-only`. Start new feature branches from the updated `main`.

Use the [Windows build instructions](../README.md) for the first checkout. The web and Windows builds use the same TypeScript screens and translations. For a gameplay change, update the corresponding TypeScript and Python rules and add the scenario to the parity cases. For a save change, check both the old-file importer and a round trip between editions.

## Build and check a candidate

Run in PowerShell at the repository root, with the build environment from the README available.

```powershell
$python = (Resolve-Path windows/.build/env/Scripts/python.exe).Path
.\windows\build.ps1 -Python $python
npm.cmd test
& $python windows/test_rules.py
& $python windows/test_ui.py --docs
& $python windows/test_package.py
Get-FileHash -Algorithm SHA256 -LiteralPath 'windows/out/ADHD Todo.exe'
```

| Check | What to look for |
| --- | --- |
| Shared tests and rule parity | The same inputs produce the same intermediate boards and points. A repeated confirmation pays once. A failed transaction preserves the previous save. |
| UI and guides | The UI suite uses disposable native databases. With `--docs`, it also replays both illustrated guides and writes 29 images to `windows/docs`. Review the screenshots beside the instructions. Use `windows/test_ui.py` alone for a regression run without replacing the images. |
| Packaged executable | The test opens and closes actual app windows, verifies a web → Windows → web transfer, compares Board, Set up and Stats, then reopens the executable and checks the saved round. |
| A second Windows PC | Copy the candidate executable to a Windows x64 PC with Edge installed. Follow the [first round](first-round.md), close the app mid-round and reopen it. For an upgrade, download a backup from the previous build first, close it, and run the candidate under the same Windows account. Verify the default board, steps, points and history. Record the Windows and Edge versions. |

## Commit and publish

Review `git diff` and `git status --short`. Stage the intended source, documentation and screenshots, review `git diff --cached`, then commit. Push the feature branch and merge the tested changes into `main`. A push to `main` runs the Pages workflow, which publishes the web build in `dist/`.

For a packaged release, tag the **tested commit**, create a GitHub Release for that tag, attach `windows/out/ADHD Todo.exe`, and include its SHA-256, supported platform and user-visible changes. The executable is a release attachment. Keep personal databases, Edge profiles, local build directories and private project notes out of the release. To check the download, compare its hash with the one calculated above. GitHub Pages serves the web edition separately.

If a candidate fails an upgrade test, keep the old executable and the pre-upgrade backup. Reproduce the issue in a separate `--data-dir`. To return to the old version, restore the backup made with that version into a separate workspace first and verify the round before continuing.

## Changes and next steps

**December 17, 2026.** Tap a completed square during the open round to undo it. The Windows app updates the board, completion records and events in one SQLite transaction. Shuffles record the new position of each check mark for later corrections.

**December 17, 2026.** Boards now have named draw periods based on local time. The Python and TypeScript rules filter tasks by time before applying priority and weights. Earlier saves have no restrictions.

**December 16, 2026.** Tap 🔓 in the top right of a task to keep that copy on the board across rounds. Tap 🔒 to unlock it. Completing a locked task earns points and counts toward Bingo as usual. When you end the round, the task returns with its steps reset. If you shuffle, the lock moves with the task.

**December 13, 2026.** The board shows the first unfinished step in grid order, skipping blank squares. In a note, press Tab or use the indent button. Select text and choose **B** or a color to highlight it.

Fixed an issue where the local server could stop as Edge relaunched during startup.

**December 3, 2026.** Edit an everyday task on the board or in its library to update its name, category, planned time, due date, note and step layout across its unfinished squares. Each square keeps its own priority and step progress. Completed records keep their original details.

**November 27, 2026.** Each board can display a main goal and one optional line of near-term priorities per task category. In Set up, the Edit board reminders button sits below the task controls. Earlier reminders without a category remain available under Uncategorized.

Set up pairs related actions in two columns. Start round and Return to round keep a full row.

**November 26, 2026.** Random fill can add tasks from both libraries to empty squares. The setup dialog previews how many everyday and one-off tasks fit.

**November 25, 2026.** Notes support web links. Tasks can be copied to their own library or moved between libraries to change type. Empty library slots display **+**. The in-app Update page dates the latest update.

The first desktop build adds offline double-click launch, a durable SQLite workspace per Windows account and transfer of single boards or full saves between editions. It carries over the sample, notes and images, Task steps, manual endings, day boundary, bilingual UI and Stats. The in-app **Update** page lists shared feature changes.

**Planned for Windows.** Build a desktop interface with PySide6 (Qt Widgets) so the board can run without a browser. It will reuse the Python board rules and SQLite saves and follow the same interactions as the web edition.

Planned shared features include more round goals and draw options, optional timers and Pomodoro sessions, finer time increments, and comparing planned with actual focus time. Optional script and AI interpretation of personal statistics is also planned. A future plugin can call the Python rules and storage modules. Cloud sync would also require user accounts, per-board access controls and a policy for merging offline edits.

<a id="zh"></a>

# Windows 版维护与发布流程

## 更新本地工作区

先运行 `git status -sb` 和 `git remote -v` 查看分支、工作区和远端。两版都在 `main` 维护，桌面版专属代码放在 `windows/`。先检查本地改动，再切到 `main`，用 `git pull --ff-only` 拉取更新。从更新后的主分支创建新功能分支。

首次构建见 [Windows README](../README.md#zh)。两版共用页面和翻译。如果改玩法，需要同时核对 TypeScript 和 Python 规则，把对应场景加进两端的对照测试。改存档时，既要能读旧档，也要能把进行中的轮次在两端来回迁移。

## 打包和验收

在仓库根目录打开 PowerShell，使用 README 中配置好的构建环境。

```powershell
$python = (Resolve-Path windows/.build/env/Scripts/python.exe).Path
.\windows\build.ps1 -Python $python
npm.cmd test
& $python windows/test_rules.py
& $python windows/test_ui.py --docs
& $python windows/test_package.py
Get-FileHash -Algorithm SHA256 -LiteralPath 'windows/out/ADHD Todo.exe'
```

| 检查 | 怎样判断通过 |
| --- | --- |
| 共用测试与规则对照 | 同一组操作的中间盘面和点数逐步一致。重复确认只发一次点，事务失败后能读回原进度。 |
| 界面与图文指南 | 测试使用临时 SQLite。带 `--docs` 会额外重走两套指南，把 29 张图写入 `windows/docs`。按图核对操作文字。日常回归只运行 `windows/test_ui.py`，即可保留现有截图。 |
| 打包产物 | 测试真实打开并关闭程序窗口，验证网页 → Windows → 网页互导，对照主板、摆盘与统计页面，再次启动 exe 读取刚才的轮次。 |
| 换一台 Windows 电脑 | 把 exe 复制到装有 Edge 的 Windows x64 电脑，按[第一轮试玩](first-round.md#zh)操作，中途关窗再开。测升级前，先用旧版本下载全部棋盘，关窗后用同一账户启动候选版本，核对默认棋盘、步骤、余额和历史，并记录 Windows 和 Edge 版本。 |

## 提交和发布

用 `git diff` 和 `git status --short` 检查改动，暂存这次的源码、文档和截图，再用 `git diff --cached` 复核并提交。推送功能分支，把通过测试的改动合并到 `main`。推送到 `main` 会触发 Pages 工作流，发布 `dist/` 中的网页构建产物。

发布可执行文件时，给**实际通过测试的提交**打标签，在 GitHub 为这个标签创建 Release，把 `windows/out/ADHD Todo.exe` 添加为附件。说明里写上 SHA-256、支持的平台和这次影响用户的变化。发布内容只包含分发所需文件，个人数据库、Edge 配置、本地构建目录和私人维护记录留在本机。下载后复算哈希，与打包时的值核对。GitHub Pages 单独提供网页版。

若升级验证失败，保留旧 exe 和升级前的备份，用单独的 `--data-dir` 重现。回到旧版本前，先在独立目录导入由旧版本制作的备份，确认轮次完整再继续。

## 本版更新与后续

**2026 年 12 月 17 日。** 在本轮结束前，点击已完成格可撤销完成。Windows 版在同一个 SQLite 事务中更新棋盘、完成记录和事件。打乱时记录各个勾号的新位置，方便撤销后修正连线统计。

**2026 年 12 月 17 日。** 棋盘可自定义本地抽选时段。Python 与 TypeScript 都先按时段筛选，再按优先级和权重抽选。旧存档中的任务默认全天可抽。

**2026 年 12 月 16 日。** 点任务格右上角的 🔓 锁定这一份任务，点 🔒 解锁。锁定任务完成后照常显示勾号、计分并参与 Bingo。手动结束本轮后，它会回到棋盘，步骤从头开始。打乱棋盘时，锁跟着任务一起移动。

**2026 年 12 月 13 日。** 棋盘格按步骤编号显示第一条未完成的内容，自动跳过空格。编辑备注时，按 Tab 或点缩进按钮即可缩进。选中文字后，点 **B** 加粗，或点色块改变文字颜色。

修复了 Edge 在启动时重启进程可能导致本地服务提前退出的问题。

**2026 年 12 月 3 日。** 在棋盘或日常库编辑任务时，名称、分类、预计时长、截止日期、备注和步骤布局会同步到库和所有关联的未完成格。每格的优先级和步骤完成进度独立，完成记录保留当时的信息。

**2026 年 11 月 27 日。** 每块棋盘可以显示一个主要目标，每个任务分类可选填一行近期要做的事。摆盘页「摆放任务」下方设有「编辑棋盘提醒」按钮。旧版已填写的近期事项保留在「未分类」下。

摆盘页将相关操作两两并排显示，「开始本轮」或「返回本轮」单独占一行。

**2026 年 11 月 26 日。** 摆盘页可从两库随机填充主板空格，确认前可预览实际能加入的日常和临时任务数量。

**2026 年 11 月 25 日。** 备注支持网址。任务可复制到对应库，也可在两库之间移动以转换类型。库中空格显示 **+**。程序内的更新页显示最近一次更新及其日期。

首版支持双击离线启动，按 Windows 账户保存固定的 SQLite 文件，还可以和网页版互导单棋盘或全量存档。示例、图文备注、任务步骤、手动收工、自定义分日、中英文和统计都沿用网页版体验。程序内的**更新**页可以查看两版共有的功能变化。

**Windows 版后续计划。** 使用 PySide6（Qt Widgets）实现可独立于浏览器运行的桌面界面，复用现有 Python 棋盘规则和 SQLite 存档，操作方式与网页版保持一致。

后续共用功能包括更多轮次目标与抽选选项、可选计时器和番茄钟、更细的时间单位、预计和实际专注时长对比，以及用脚本和可选 AI 接口解读个人统计。未来的插件可以调用现有 Python 规则和存储模块。云同步还需要用户账户、棋盘访问权限和离线修改的合并规则。
