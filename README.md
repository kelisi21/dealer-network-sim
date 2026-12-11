# 我的专营店

这是一个斜俯视门店经营试玩。选址和组建班组后，展车、员工和工位进入场景。点击车、顾客或设备安排试驾、交付、维修和备件，员工按排程继续营业。

[打开 GitHub Pages 试玩](https://kelisi21.github.io/dealer-network-sim/)

## 试玩

1. 选店址和接待能力，点「开始营业」。新手教程会指出看车试驾、维修台和零件库的位置。教程可以跳过，也能在「业务手册」里重新打开。
2. 营业时钟会自动走动，现实约 60 分钟走完 09:00 到 17:00。点车辆、顾客或维修台可以看进度和可执行操作。从「查看六款车」可以看车图，首店还可以从这里进货。
3. 首店完成三天结算及基础业务后，打开「区域地图」筹开零售中心或服务中心。进入新店查看自己的设备和车辆，调拨或接单后可从地图查看跨店路线。
4. 「回看刚才」使用已办结的真实游戏事件重放一笔业务。可在「经营记录」查看日结及历史事件，在「业务手册」查看官网依据。

进度按浏览器和站点独立存储。关闭页面后按实际离开时长补算，最多计算 8 个现实小时。点击「暂停营业」会冻结时钟和工作进度，继续营业时从原处接上。报表数据为模拟情景。

## 本地运行

```powershell
python -m http.server 8893 --bind 127.0.0.1
```

打开 http://127.0.0.1:8893/ 。项目使用原生网页模块，需通过 HTTP 或 HTTPS 打开。

## 发布

GitHub Pages 以 `main` 分支根目录为来源。网页及资源均使用相对路径，可在仓库子路径下运行。

## 维护

- `game.mjs` 包含网点能力、业务规则、试营业情景、款项和资源状态。界面逐分钟走钟，模拟每个营业日处理 16 个半小时时段。
- `storage.mjs` 使用 IndexedDB 事务补算和保存进度，多标签页共享本浏览器的存档。
- `app.mjs` 管理经营页面和玩家操作，`tutorial.mjs` 提供新手引导。`scene.mjs` 和 `map.mjs` 共享 `camera.mjs` 的斜俯视投影。
- `vehicles.mjs` 记录车型和模拟车价，`assets/vehicles/` 是从东风日产官网公开车图裁切、压缩的透明素材。

车型权益和渠道职责参考东风日产公开资料，具体依据在游戏的「业务手册」中。店名、客户、客流、价格和开店条件均为模拟设定。

车型图源为东风日产官网。 [N7](https://www.dongfeng-nissan.com.cn/car/n7) · [N6](https://www.dongfeng-nissan.com.cn/car/n6) · [NX7](https://www.dongfeng-nissan.com.cn/car/nx7) · [NX8](https://www.dongfeng-nissan.com.cn/car/NX8) · [轩逸家族图采用十五代轩逸](https://www.dongfeng-nissan.com.cn/car/sylphy-15th) · [天籁·鸿蒙座舱](https://www.dongfeng-nissan.com.cn/car/teana)
