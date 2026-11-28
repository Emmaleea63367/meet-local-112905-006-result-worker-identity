# 多地赛果计算的工作负载身份与分区委托

用于赛果作业联调的机房签发方、比赛调度和成绩汇总接件。 资料、人名、联络字段和所有服务均为本地合成。

## 联调使用

使用 Node.js 22。依赖以 package-lock.json 为准，可运行 `npm ci`。 执行 `npm test` 核对合成资料、联调端和实际提供的协议样本。

执行 `npm run partner` 启动协作方资料端，监听本机 3200 端口。启动时可用 PORT 改端口。`GET /` 列出资料表，`GET /data/:table` 返回指定表的原始行与演练时钟约定。同样的资料保存在 `data/exchange.json`，供不运行 HTTP 时直接读取。每张表的 id 只在该来源内识别记录。

执行 `npm run sample` 取得一份本地协议样本。样本生成器仅模拟独立协作端。

资料端还提供 `POST /results/:id` 和 `GET /results/:id`，使用请求业务编号递交和查接件。相同编号重递相同报文取得原回执，报文不同返回 409。同一进程中的回执可以回查，关停后开始新一轮联调。请求头 `x-local-delivery` 为 `lost-before` 时模拟保存前断开，`lost-after` 时模拟保存后不返回结果。默认正常接件。这些回执仅是独立协作方的传输事实。

## 资料约定

issuers 为机房认证来源；issuer 及 subject 组合识别实例。JWT 演练签名算法 EdDSA，aud 为 local-race-worker；claims.run、claims.build 和 claims.machineRoom 为机房事实，claims.cnf.jkt 为作业凭据的 JWK 指纹。可用样例生成器生成短时有效的本地签章。
attempts 是调度事实。用途 public 和 umpire-review，并不是分区访问权限。partitionCatalog 中 fields 的 public 或 restricted 为当前资料分类。reads 是资料端以 readId 给出的实际读取凭据，包含范围和字段分类。摘要来源以 readId 为据，不采信成品声称自己未使用的现有读取。支持一份成绩的 readIds 跨多个输入版本，重复提交不得把原产品来源洗成另一份。
buildPolicies 确认构建被允许的能力。buildNotices 的 effective 是业务时间，received 为可知时间。attemptChanges 只改变指定作业的调度；不删除它早前的读取或接件事实。results 接件通道按 resultId 保存独立上传，报文包含 attempt、partition、purpose、readIds 和 outputRevision。
工作负载持有证明用实例私钥签本次交换的 nonce 和源回执编号 subjectTokenId，目标接收方固定为 race-runtime-exchange。
