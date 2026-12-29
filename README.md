# HomeProxy Multipath

[中文](#中文) · [English](#english)

## 中文

基于 HomeProxy 扩展的 OpenWrt LuCI 多路径四层（L4）中继配置与监控前端，面向 `sing-box 1.14` 与 [singbox-multipath](https://github.com/WuSiYu/singbox-multipath)（`multipath2` 系列，线协议 v17、状态格式 schema 6），提供客户端多路径节点编排、汇聚服务端入站配置以及每秒刷新的三视图实时状态面板。

![Multipath status dashboard](screenshot.png)

### 安装与配套要求

1. 安装对应系统的 LuCI 软件包（OpenWrt 25.x / snapshot 使用 `.apk`，OpenWrt 24.10 及更早版本使用 `.ipk`）。
2. OpenWrt 官方软件源中的 `sing-box` 不含 Multipath 协议实现，请将路由器的 `/usr/bin/sing-box` 替换为 [singbox-multipath](https://github.com/WuSiYu/singbox-multipath) 同架构的配套构建（当前需线协议 v17、状态格式 schema 6），并确保远端汇聚节点运行相同线协议版本的构建（若后续版本升级线协议需双端同步更新）。
3. 状态页会自动校验本机 `sing-box` 构建类型、状态文件 schema 版本及远端协议握手状态，并在版本不匹配时给出明确提示。

### 客户端多路径节点配置

在「节点设置」中新建类型为 **Multipath** 的节点，将 2 至 3 个底层传输节点组合为一个多路径出站：

- **2–3 条平级腿（Leg 1–3）与方向模式**：
  每条腿引用一个独立的子出站节点（保留本地绑定的出站网卡与 QUIC/Hysteria2 带宽参数），并按**上传**和**下载**分别指定承载模式：
  - **全部流量（`all`）**：同时发送小流量并发副本并参与大流量最早完成优先（ECF）带宽聚合（每个方向至少需有一条腿设为全部流量）。
  - **仅小流量（`small`）**：平时仅承载交互、网页、远程终端、实时语音等小流量并发副本，不消耗大流量传输额度；当所有 `all` 腿不可用时自动接手大流量。
  - **仅备用（`backup`）**：正常时零业务流量，仅在前两层路径均不可用时顶上；上下行均为 `backup` 的计费链路（如 4G/5G 移动网卡）仅在故障接管发生时按需建连。
- **典型部署方式**：
  1. **单汇聚端本机回环（推荐）**：在汇聚服务器上运行外层加密传输监听与仅监听 `127.0.0.1:39000` 的 Multipath 入站；客户端一条腿选直连该汇聚服务器的传输节点，另一条腿选经低时延转发主机 L3/L4 端口转发至该汇聚服务器的传输节点，聚合服务器地址填 `127.0.0.1`、端口 `39000` 并填写一致的预共享密钥。Multipath 端口无需向公网暴露。
  2. **跨节点公网汇聚**：客户端两条腿分别连接两台独立运行的远端传输节点（无需做系统级端口转发），在作为汇聚端的服务器上让 Multipath 入站监听公网端口（同时放行 TCP 与 UDP）；聚合服务器填写该汇聚端的公网地址与端口，**务必设置高强度预共享密钥**，并在汇聚端设置 `allowed_ips` 白名单仅放行本机与另一台中继节点的出口 IP。
  3. **本地多上联宽带叠加**：在各条腿引用的子节点（或在自定义路由的对应路由节点）上分别绑定不同 WAN 接口（如 `pppoe-wan` 与 `pppoe-wan2`）；若多条腿绑定了同一接口，表单会自动给出提示。
- **分流阈值与高级实验选项**：
  - **小流量速率**（默认 `24` Mbps）与**大流量回落小流量**（`bulk_fallback`，适合长连接混合交互与大块传输）。
  - **Multipath 提前写入**（默认开启）：握手与首批数据合并发送，节省一次往返。
  - **实验：小流量改走 UDP 数据报**（默认关闭）：针对高丢包广域网链路，将小流量 TCP 数据与确认改走各腿原生 UDP（如 Hysteria2 / TUIC）；勾选后**默认自动启用「实验：小流量数据报纠删码」**（按各腿实测丢包率自适应配发 Reed-Solomon 校验片，到达即恢复丢包；也可手动取消勾选以使用纯数据报重传）。
  - 其余帧大小、故障切换时限、回切观察期、内存上限与缓冲上限默认按带宽时延积和可用内存自动调节，常规使用无需改动。

### 汇聚服务端入站配置

「服务端」页面支持创建 **Multipath** 入站，可配置监听地址与端口、预共享密钥（`psk`）、允许来源网段（`allowed_ips`）、内存上限与握手超时（支持 `10`、`10s`、`1500ms`、`1m` 等写法）；勾选自动防火墙时会为监听端口同时放行 TCP 与 UDP。

### 实时多路径状态面板

「Multipath 状态」页每秒无闪烁原地刷新，提供三种可切换视图并自动记忆偏好：

- **流向图（Flow map）**：以桑基流带实时展示最活跃连接及汇总流量在各条腿上的分流比例、小流量多发倍数（`×2`/`×3`）与各腿累计有效数据/线字节。
- **中控屏（Control screen）**：紧凑展示各腿在线状态、RTT、近期探测丢包、承载角色与最新路径事件。
- **原理图（Schematic）与连接管道**：绘制本机到汇聚端上下行各腿拓扑，并对最繁忙连接可视化展示发送历史磁带、未发送队列、各腿在途指针、重排空洞等待时长及数据报重传指标。
- **诊断与统计明细**：包含各腿 TCP/UDP 健康探测与恢复观察倒计时、远端下行调度回执、小流量副本占比、**小流量数据报收发与纠删码校验片、数据报确认载荷流量（`↓ ack_rx_bytes · ↑ ack_tx_bytes`）**、重传/重注入计数以及本机内存分区与公平窗口份额。

---

## English

An OpenWrt LuCI configuration and monitoring frontend built on HomeProxy for `sing-box 1.14` and the [singbox-multipath](https://github.com/WuSiYu/singbox-multipath) experimental multipath Layer-4 relay (`multipath2` series, wire protocol v17, status schema 6), providing client multipath leg orchestration, server inbound setup, and a 1-second live three-view status dashboard.

### Requirements

1. Install the `.apk` package on OpenWrt 25.x / snapshot or `.ipk` on OpenWrt 24.10 and earlier.
2. Replace `/usr/bin/sing-box` on the router with the matching architecture binary (wire protocol v17, status schema 6) from [singbox-multipath](https://github.com/WuSiYu/singbox-multipath) (the stock OpenWrt feed `sing-box` does not include Multipath), and run a build with the same wire protocol version on the remote aggregation server.

### Features

- **2–3 Equal Legs with Per-Direction Modes**: Combine two or three child transport nodes (preserving local interface bindings and QUIC/Hysteria2 bandwidths across refreshes) with independent `All flows`, `Small flows only`, or `Backup only` modes for upload and download.
- **Flexible Topologies**: Supports single-hub loopback aggregation (`127.0.0.1` Multipath listener behind a direct transport leg + an L3/L4 port-forwarded relay leg, recommended), cross-node public relay aggregation (public Multipath listener protected by `psk` and `allowed_ips`), and local multi-WAN interface binding with duplicate-interface warnings.
- **Experimental Loss-Resistant Datagrams & Default-On FEC**: Enabling *Experimental: small flows as UDP datagrams* automatically enables *Experimental: error correction for small-flow datagrams* by default (and allows unchecking it for pure datagram retransmission).
- **Three-View Live Dashboard**: Switch between **Flow map**, **Control screen**, and **Schematic** views with live connection pipeline tapes, per-leg TCP/UDP probe loss, remote downlink telemetry, small-flow datagram & parity counters, **datagram acknowledgement payload counters (`↓ ack_rx_bytes · ↑ ack_tx_bytes`)**, and memory budget diagnostics.
