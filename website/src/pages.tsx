/**
 * 官网五页与租户单页组件：使用 React Router data mode 的 loader 数据渲染。
 * 复用约定：页面为纯展示组件，联系表单在客户端调用内容云函数公开端点。
 * 关键约束：不硬编码密钥，价格按整数分转元展示，手机号由服务端脱敏存储。
 */
import { useState, type FormEvent, type ReactElement } from 'react'
import { Link, Outlet, useLoaderData, useParams } from 'react-router'
import { AD_SLOTS, GATEWAY_BASE, SITE_CONTENT, type HelpArticle, type PricingPlan, type SiteSection } from './data'

export function Layout(): ReactElement {
    return (
        <>
            <header>
                <strong>微边商户运营平台</strong>
                <nav>
                    <Link to="/">首页</Link>
                    <Link to="/product">产品</Link>
                    <Link to="/pricing">定价</Link>
                    <Link to="/help">帮助</Link>
                    <Link to="/contact">联系</Link>
                </nav>
            </header>
            <main>
                <Outlet />
            </main>
            <footer>© 2026 微边商户运营平台 · 基于 CloudBase</footer>
        </>
    )
}

export function HomePage(): ReactElement {
    const sections = useLoaderData() as SiteSection[]
    return (
        <>
            <section>
                {sections.map((item, index) => (
                    <div key={item.sectionKey}>
                        {index === 0 ? <h1>{item.title}</h1> : <h2>{item.title}</h2>}
                        <p className="muted">{item.body}</p>
                    </div>
                ))}
                <Link className="primary" to="/pricing">查看套餐</Link>
            </section>
            <div className="grid">
                {AD_SLOTS.map((slot) => (
                    <div className="card" key={`${slot.code}-${slot.tier}`}>
                        <strong>{slot.title}</strong>
                        <p className="muted">档位：{slot.tier}</p>
                    </div>
                ))}
            </div>
        </>
    )
}

export function ProductPage(): ReactElement {
    return (
        <section>
            <h1>产品能力</h1>
            <div className="grid">
                {[
                    ['商品与库存', 'SPU/SKU 主数据、配方与门店库存 CAS 扣减'],
                    ['订单与支付', '七态状态机、支付双通道与对账、退款审批'],
                    ['轻量商城', '单门店购物车、服务端重算、运费模板与售后'],
                    ['经营分析', '日聚合、移动均值预估、告警与场景归因'],
                ].map(([title, body]) => (
                    <div className="card" key={title}>
                        <h2>{title}</h2>
                        <p className="muted">{body}</p>
                    </div>
                ))}
            </div>
        </section>
    )
}

export function PricingPage(): ReactElement {
    const plans = useLoaderData() as PricingPlan[]
    return (
        <section>
            <h1>套餐与定价</h1>
            <div className="grid">
                {plans.map((plan) => (
                    <div className="card" key={plan.code}>
                        <h2>{plan.name}</h2>
                        <p>¥{(plan.priceCentsMonthly / 100).toFixed(2)} / 月</p>
                        <p className="muted">商城商品上限 {plan.mallSkuLimit} · 月商城订单上限 {plan.mallOrderLimit}</p>
                        <ul>{plan.features.map((feature) => <li key={feature}>{feature}</li>)}</ul>
                    </div>
                ))}
            </div>
        </section>
    )
}

export function HelpPage(): ReactElement {
    const articles = useLoaderData() as HelpArticle[]
    return (
        <section>
            <h1>帮助中心</h1>
            <ul>
                {articles.map((article) => (
                    <li key={article.slug}>
                        <Link to={`/help/${article.slug}`}>{article.title}</Link>
                    </li>
                ))}
            </ul>
        </section>
    )
}

export function HelpArticlePage(): ReactElement {
    const article = useLoaderData() as HelpArticle | null
    if (article === null) return <section><h1>文章不存在</h1></section>
    return (
        <section>
            <h1>{article.title}</h1>
            <p className="muted">分类：{article.category}</p>
            <p>{article.content}</p>
            <Link to="/help">返回帮助中心</Link>
        </section>
    )
}

export function ContactPage(): ReactElement {
    const [name, setName] = useState('')
    const [phone, setPhone] = useState('')
    const [content, setContent] = useState('')
    const [message, setMessage] = useState('')

    const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
        event.preventDefault()
        setMessage('')
        if (name.trim() === '' || content.trim() === '') {
            setMessage('请填写姓名与咨询内容')
            return
        }
        try {
            const response = await fetch(`${GATEWAY_BASE}/content/public/contact/submit`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ name: name.trim(), phone: phone.trim() || null, content: content.trim() }),
            })
            const data = await response.json() as { code?: string; message?: string }
            if (!response.ok) {
                setMessage(data.message ?? '提交失败，请稍后重试')
                return
            }
            setName('')
            setPhone('')
            setContent('')
            setMessage('提交成功，我们会尽快与您联系')
        } catch {
            setMessage('网络异常，请稍后重试')
        }
    }

    return (
        <section>
            <h1>联系我们</h1>
            <form onSubmit={(event) => { void handleSubmit(event) }}>
                <input placeholder="姓名" value={name} onChange={(event) => setName(event.target.value)} />
                <input placeholder="手机号（选填）" value={phone} onChange={(event) => setPhone(event.target.value)} />
                <textarea placeholder="咨询内容" rows={5} value={content} onChange={(event) => setContent(event.target.value)} />
                <button type="submit">提交咨询</button>
            </form>
            {message !== '' && <p className="muted">{message}</p>}
        </section>
    )
}

export function TenantPage(): ReactElement {
    const { slug } = useParams()
    return (
        <section>
            <h1>商户展示页</h1>
            <p className="muted">场景短码：{slug ?? 'demo'}</p>
            <p>{SITE_CONTENT.TENANT[0]?.body}</p>
        </section>
    )
}
