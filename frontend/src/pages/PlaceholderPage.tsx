import { Card } from '../components/ui'

export function PlaceholderPage({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold">{title}</h1>
      <Card>
        <p className="text-sm text-zinc-500">{description}</p>
      </Card>
    </div>
  )
}
