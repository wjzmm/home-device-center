# 家庭中心 · Home Device Center Family

用 Home Assistant 的区域和设备自动生成家庭首页。用浏览器登录即可使用，不需要单独的服务器或数据库。

[安装到 Home Assistant](https://my.home-assistant.io/redirect/hacs_repository/?owner=wjzmm&repository=home-device-center&category=integration)　[安装后添加集成](https://my.home-assistant.io/redirect/config_flow_start/?domain=home_device_center_family)　[下载源码](https://github.com/wjzmm/home-device-center/archive/refs/heads/main.zip)

## 第一次使用

1. 使用管理员账号打开安装链接，确认仓库和版本。自定义仓库需要在 Marketplace 关联 GitHub。早期 HA 版本使用 HACS。如果不想关联，按下方离线步骤安装。
2. 添加「家庭中心」或 Home Device Center Family。安装后没有弹出向导时使用上方「安装后添加集成」链接。
3. 在 HA 地址后加 `/home-device-family-app/index.html`，用自己的 HA 账号登录。收藏这个无参数地址，手机也可以将它添加到主屏幕。
4. 管理员打开 `/home-device-family-app/admin.html` 或 HA 侧栏「家庭中心」。可在「管理 → 户型」画图、导入户型图片或使用已有 Homeslice 模型。不画图也能按房间浏览。

## 邀请家人

1. 确认家人有可登录的 HA 普通账号。没有账号时，在「设置 → 人员」创建，或从「共享」中的链接前往。每人使用自己的账号。
2. 管理员打开「家庭管理 → 共享 → 邀请成员」，选账号、房间和权限。核对后点「生成邀请」。可以当面扫码，也可以将邀请链接私下发给本人。
3. 家人连接能访问同一 HA 地址的网络，用手机相机扫码。在浏览器中用指定账号登录，确认房间和权限后点「确认加入」。
4. 首页按可见设备自动生成。点「选常用房间和设备」可置顶 3 个房间、选择 4 个快捷设备，也可点「稍后」。保存后，同一账号在其他设备刷新即可看到。清空选择再保存会恢复自动推荐。

每份邀请限指定账号使用一次，15 分钟内有效。重新生成会替换该账号的旧邀请。管理员可在成员详情撤销。修改该成员权限、更新共享户型或重启 HA 会让相应邀请失效。二维码在浏览器本地生成，不需要外部扫码服务。

**确认加入之前，原有权限仍然生效。** 新普通账号默认可以查看 HA 允许读取的全部房间。如需从第一次登录起就限制家庭页，请先在「共享 → 成员」直接设置指定区域或停用，再发邀请。家庭页的限制不改变 HA 其他入口的权限。

## 家庭共享与权限

- 管理页右上角点「共享」，从个人方案或 Homeslice 中选择一份户型，核对房间并发布。家人刷新后能看到这份户型、家具和允许读取的点位。编辑后请重新发布。撤回后，普通成员只看房间列表。
- 普通账号默认只能查看。管理员可选择具体 HA 区域、允许控制单灯和风扇，或停用成员对新版家庭页的访问。限制区域后不下发整套户型。创建账号、品牌授权和配对仍由 HA 完成。
- 服务端使用当前登录人的 HA 权限和本应用的授权范围共同检查请求。此设置仅约束本应用，不会收紧其他 HA 页面或 API 的原有权限。请使用可信 HTTPS，避免共用管理员账号。
- 能看到设备事件不代表可以播放视频。页面不会主动拉取摄像头画面。设备控制需要明确确认，可能触发已有自动化。

## 离线安装与更新

先备份 HA 配置。下载[发布页](https://github.com/wjzmm/home-device-center/releases/latest)的集成包或源码并解压，只复制 `custom_components/home_device_center_family` 到 HA 配置目录中的 `custom_components/`。检查配置，手动安装或升级已加载的组件时安排一次 Core 重启，首次安装需从「设置 → 设备与服务」添加集成。升级已有 v1.3 时无需重新添加，重启后刷新网页即可。无须编辑 YAML。已安装旧版设备中心可继续保留。

家庭设置保存在 HA 本机，静态文件不应包含私人数据。卸载前请退出登录并核对会话。移除条目后按 HA 提示处理旧文件和重启。提交问题时不要发送真实户型、设备标识、家庭成员信息或登录令牌。

[问题反馈](https://github.com/wjzmm/home-device-center/issues) · [Apache-2.0](LICENSE) · SHA-256 兼容模块与二维码生成库（qrcode-generator 2.0.4）各随附 MIT 许可

本项目由社区独立维护。
