// SPDX-License-Identifier: Apache-2.0
// Static instructions only. A config entry describes a configured integration,
// not installed software, a particular appliance, or a successful pairing.
const guides = [
  {
    id: "xiaomi_home", name: "米家", subtitle: "Xiaomi Home · 小米账号",
    terms: "小米 Xiaomi Home Mi Home 米家 智能灯 风扇",
    steps: [
      "在米家 App 确认设备所在的地区和家庭。",
      "在 HA 搜索 Xiaomi Home，选择相同地区，跳转到小米授权页登录。",
      "勾选要同步的家庭和设备，再按「米家」筛选导入结果。",
    ],
  },
  {
    id: "uiot_home", name: "UIOT 智能家居", subtitle: "Uiot Home · 主机与家庭",
    terms: "UIOT Home 超级智慧家 主机 全屋 智能家居 地暖 空调 窗帘",
    steps: [
      "在对应版本的 UIOT App 中确认主机在线，账号可以访问目标家庭。",
      "在 HA 搜索 Uiot Home，登录后选择要同步的家庭。",
      "如果家庭名称为空，先在 App 的「关于」中核对主机别名。",
    ],
  },
  {
    id: "midea", name: "美的", subtitle: "Midea · 局域网连接",
    terms: "美的美居 MSmartHome 厨电 微波炉 蒸烤箱 空调",
    steps: [
      "确认家电已联网，HA 可以通过局域网访问它。",
      "在「设备与服务」查看已发现的设备，或搜索内置的 Midea。按型号核对设备。",
      "如需云端授权，选择绑定设备的服务商，按 HA 向导完成验证。",
    ],
  },
  {
    id: "haier", name: "海尔智家", subtitle: "海尔智家 · 社区集成",
    terms: "海尔 Haier 海尔智家 冰箱 洗衣机 干衣机 热水器",
    steps: [
      "在海尔智家 App 核对账号下的设备和型号。不同型号可导入的功能不同。",
      "在 HA 搜索「海尔智家」，按向导选择网页登录或账号密码登录。",
      "网页回调失败时，先核对集成要求的回调地址。只有短信登录时先确认版本支持。",
    ],
  },
  {
    id: "dreame_vacuum", name: "追觅", subtitle: "Dreame Vacuum · 社区集成",
    terms: "Dreame Vacuum Dreamehome 追觅生活 扫地机 扫拖机器人",
    steps: [
      "在追觅生活 App 核对机器人型号、账号和地区。",
      "在 HA 搜索 Dreame Vacuum，选择 Dreamehome 和对应的服务器地区。",
      "请用邮箱注册的追觅账号和密码登录。向导不支持手机号或短信验证码。",
    ],
  },
  {
    id: "matter", name: "Matter", subtitle: "Wi-Fi 或 Thread · 手机配对",
    terms: "Matter Thread Wi-Fi 多平台 共享 桥接 扫码",
    steps: [
      "确认 HA 已连接 Matter Server。Thread 设备还要有可用的边界路由器。",
      "新设备可在 HA 手机 App 中添加。开启蓝牙，按向导扫描配对码。",
      "设备已在其他平台使用时，从原平台发起共享，使用新生成的配对码。",
    ],
  },
  {
    id: "homekit_controller", name: "HomeKit 设备", subtitle: "HomeKit Device · 导入配件",
    terms: "HomeKit Device Apple Home 苹果家庭 配件 配对",
    steps: [
      "确认目标是把配件接入 HA。要把 HA 设备带到苹果家庭，请查看 HomeKit 桥接。",
      "准备配对码，核对配件是否已绑定其他控制器。已绑定时先评估迁移影响。",
      "在「设备与服务」找到待配对的配件，按向导输入配对码。",
    ],
  },
  {
    id: "zha", name: "Zigbee", subtitle: "ZHA · 本地协调器",
    terms: "ZHA Zigbee Home Automation 协调器 网关 传感器",
    steps: [
      "确认 HA 有可用的 Zigbee 协调器，未被其他服务占用。",
      "在 HA 搜索 Zigbee Home Automation，按向导选择协调器。",
      "在 ZHA 中添加新设备，按厂商说明进入配对模式。已接入其他网关时先评估迁移影响。",
    ],
  },
];

const setupFailures = new Set(["setup_retry", "setup_error", "migration_error", "failed_unload"]);

function guideStatus(id, snapshot) {
  const { entries, flows, availability, connected } = snapshot || {};
  const states = [availability?.entries, availability?.flows];
  if (connected === false || !Array.isArray(entries) || !Array.isArray(flows) ||
      states.some(state => state !== "loading" && state !== "ready")) return "读取不完整";
  if (states.includes("loading")) return "读取中";

  const tasks = flows.filter(flow => flow?.domain === id);
  if (tasks.some(f => f.kind === "reauth")) return "需续登";
  const configured = entries.filter(entry => entry?.domain === id);
  const active = configured.filter(entry => !entry.disabled_by);
  if (active.some(e => setupFailures.has(e.state))) {
    return active.some(e => e.state === "loaded") ? "部分异常" : "加载异常";
  }
  if (tasks.some(f => f.kind === "discover")) return "有新发现";
  if (tasks.length) return "待核对";
  if (!configured.length) return "未找到配置";
  if (!active.length) return "已禁用";
  // A configured entry need not be loaded, reachable, or associated with devices.
  return "已配置";
}

export function getGuides(snapshot) {
  return guides.map(({ id, name, subtitle, terms, steps }) => ({
    id, name, subtitle, steps: [...steps],
    terms: [name, subtitle, id, terms].join(" ").toLowerCase(),
    status: guideStatus(id, snapshot),
  }));
}
