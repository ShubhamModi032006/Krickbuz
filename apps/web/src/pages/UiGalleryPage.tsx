import {
  Badge,
  Button,
  Input,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  ThemeProvider,
  Toggle,
  useTheme,
} from '@krikbuzz/ui';

function GalleryContent() {
  const { resolved, toggle } = useTheme();

  return (
    <div className="min-h-screen bg-[var(--bg-base)] text-[var(--text-primary)] p-6 space-y-8 max-w-4xl mx-auto">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-4">
        <div>
          <h1 className="text-2xl font-bold font-display">Krikbuzz UI Gallery (Dev Only)</h1>
          <p className="text-xs text-[var(--text-secondary)]">Theme: {resolved}</p>
        </div>
        <Button variant="secondary" onClick={toggle}>
          Switch to {resolved === 'dark' ? 'light' : 'dark'}
        </Button>
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-secondary)]">
          Primitives
        </h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary">Primary</Button>
          <Button variant="accent">Accent</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Danger</Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant="default">Default</Badge>
          <Badge variant="primary">Live</Badge>
          <Badge variant="accent">Boundary</Badge>
          <Badge variant="danger">Wicket</Badge>
          <Badge variant="info">Info</Badge>
        </div>
        <div className="max-w-sm">
          <Input placeholder="Sample input..." />
        </div>
        <div className="flex gap-2">
          <Toggle>Announce every ball</Toggle>
          <Skeleton className="h-9 w-36" />
        </div>
        <Tabs defaultValue="a" className="max-w-md">
          <TabsList className="grid grid-cols-2 w-full">
            <TabsTrigger value="a">Tab A</TabsTrigger>
            <TabsTrigger value="b">Tab B</TabsTrigger>
          </TabsList>
          <TabsContent value="a" className="p-3 text-sm">Panel A content</TabsContent>
          <TabsContent value="b" className="p-3 text-sm">Panel B content</TabsContent>
        </Tabs>
      </section>
    </div>
  );
}

export function UiGalleryPage() {
  return (
    <ThemeProvider>
      <GalleryContent />
    </ThemeProvider>
  );
}
