import Link from "next/link";
import { ArrowLeft, Bluetooth, HeartPulse, Mail, ShieldCheck, Smartphone, UserRound } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

export const metadata = {
  title: "使用帮助与排障中心",
  description: "了解如何关联患者、绑定护士、连接双 BT50、找回账号和管理个人数据。",
};

const topics = [
  {
    id: "setup", icon: UserRound, title: "新手建档与绑定护士",
    steps: [
      "用家属账号登录，进入「我的」。联系人资料与患者档案分开保存，请核对患者身份。",
      "已有档案时，向护士索取关联码并关联已有患者，避免重复建档。首次使用且没有档案时，按提示自助建档。",
      "在患者档案中输入主管护士提供的归属码，核对绑定后的护士姓名。关联码用于找档案，归属码用于绑定护士。",
    ],
  },
  {
    id: "devices", icon: Bluetooth, title: "双 BT50 佩戴、归零与蓝牙排障",
    steps: [
      "在「设备连接」分别绑定两只 WT9011DCL-BT50。按护理团队指导固定在同侧大腿和小腿，保持安装方向一致。",
      "在 Android 网关核对患者 ID 和两只设备的位置。双路连接后，腿放松到舒适伸直位，保持静止，依次确认三项并保存基础校准。不要强行压直。",
      "重新佩戴、交换设备或绑带移位后，请重新归零。角度异常时先核对位置和方向，不要根据读数自行增加训练量。",
      "搜不到设备时，检查两只设备的电量、手机蓝牙和附近设备权限。靠近传感器，断开其他手机的占用，再用网关重新扫描。",
      "只有一路数据时，逐一核对设备编号与佩戴位置。双路已连接但页面未更新时，检查网关网络、上传状态与患者 ID。",
    ],
  },
  {
    id: "account", icon: Mail, title: "邮箱验证码与账号问题",
    steps: [
      "收不到验证码时，核对邮箱拼写，检查垃圾邮件和拦截规则。倒计时结束后再重发，使用最新一封邮件中的验证码。",
      "验证码失效时，确认当前操作是注册还是重置密码。遇到请求过于频繁的提示，请按页面提示稍后再试。",
      "忘记密码时，在登录页选择「忘记密码」。没有自助入口或护士账号无法登录时，请联系机构管理员。不要向他人提供密码或验证码。",
    ],
  },
  {
    id: "privacy", icon: ShieldCheck, title: "数据权利与账号注销",
    steps: [
      "进入资料页的「数据权利与账号注销」，在可信设备下载 JSON 数据副本。联系资料可在基本资料中修改，病历有误请联系护理团队核实。",
      "仅本地注册账号可自助注销。注销后无法恢复登录，家属关联和网关凭据失效，临床病历与审计日志按隐私政策保留。",
    ],
  },
  {
    id: "home", icon: Smartphone, title: "添加到手机主屏幕",
    steps: [
      "先在手机浏览器打开平台首页。若在聊天应用内打开，请先选择用系统浏览器打开。",
      "iPhone 用户在 Safari 点「分享」，选择「添加到主屏幕」，再点「添加」。",
      "Android 用户打开 Chrome 菜单，选择「添加到主屏幕」或「安装应用」，按提示确认。查看最新记录仍需联网。",
      "觉得文字偏小时，可在「我的」或「资料」打开「关怀大字」。同一浏览器会记住选择。",
    ],
  },
];

export default function HelpPage() {
  return (
    <main className="min-h-dvh bg-canvas px-4 py-6 text-ink-900">
      <div className="mx-auto max-w-3xl space-y-5">
        <nav className="flex items-center justify-between text-sm font-medium text-sage-700">
          <Link className="flex items-center gap-1" href="/"><ArrowLeft className="size-4" />返回首页</Link>
          <Link className="inline-flex items-center" href="/login">返回登录</Link>
        </nav>
        <h1 className="text-2xl font-semibold">使用帮助与排障中心</h1>
        <aside className="rounded-2xl border border-red-200 bg-red-50 p-4 text-red-900">
          <h2 className="flex items-center gap-2 font-semibold"><HeartPulse className="size-5" />紧急情况请立即就医</h2>
          <p className="mt-2 leading-7">出现胸痛、呼吸困难等急症时，立即停止训练并联系当地急救服务。平台不提供实时急救监护，请勿等待预警或护士回复。</p>
        </aside>
        <nav aria-label="帮助目录" className="grid gap-2 sm:grid-cols-2">
          {topics.map(({ id, icon: Icon, title }) => (
            <a key={id} href={`#${id}`} className="flex min-h-12 items-center gap-3 rounded-xl bg-sage-50 px-4 py-2 text-sm font-medium text-sage-700 hover:underline">
              <Icon className="size-5 shrink-0" />{title}
            </a>
          ))}
        </nav>
        {topics.map(({ id, title, steps }) => (
          <Card key={id} id={id} className="scroll-mt-4">
            <CardContent className="pt-4 md:pt-5">
              <h2 className="mb-3 text-lg font-semibold">{title}</h2>
              <ol className="list-decimal space-y-3 pl-5 leading-7 marker:font-semibold marker:text-sage-700">
                {steps.map(step => <li key={step}>{step}</li>)}
              </ol>
            </CardContent>
          </Card>
        ))}
        <footer className="flex flex-wrap gap-4 text-sm text-sage-700 underline">
          <Link href="/legal/privacy">隐私政策</Link>
          <Link href="/legal/disclaimer">医疗免责声明</Link>
        </footer>
      </div>
    </main>
  );
}
