import { useState } from 'react';
import { Tab, TabList, TabPanel, Tabs } from '../components/ui/index.ts';
import { GallerySection } from './GallerySection.tsx';

// Tabs in both variants, for the `#/ui` page. The examples are invented.
export function TabsGallery() {
  const [view, setView] = useState('thread');
  const [range, setRange] = useState('week');
  return (
    <GallerySection title="Tabs">
      <div className="w-full">
        <Tabs value={view} onValueChange={setView}>
          <TabList label="TODO views">
            <Tab value="thread" count={4}>
              Thread
            </Tab>
            <Tab value="artifacts" count={2}>
              Artifacts
            </Tab>
            <Tab value="links" count={0}>
              Links
            </Tab>
          </TabList>
          <TabPanel value="thread" className="py-3 text-sm text-body">
            Four messages about the spring workshop.
          </TabPanel>
          <TabPanel value="artifacts" className="py-3 text-sm text-body">
            An agenda and a budget.
          </TabPanel>
          <TabPanel value="links" className="py-3 text-sm text-muted">
            No links yet.
          </TabPanel>
        </Tabs>
      </div>
      <Tabs value={range} onValueChange={setRange} variant="pills">
        <TabList label="Range">
          <Tab value="day">Day</Tab>
          <Tab value="week">Week</Tab>
          <Tab value="month">Month</Tab>
        </TabList>
      </Tabs>
    </GallerySection>
  );
}
