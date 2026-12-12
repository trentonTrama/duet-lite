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
      {/* Its own row: the section lays its examples out side by side. */}
      <div className="w-full">
        <Tabs value={range} onValueChange={setRange} variant="pills">
          <TabList label="Agenda">
            <Tab value="today">Today</Tab>
            <Tab value="week">This week</Tab>
          </TabList>
          <TabPanel value="today" className="py-3 text-sm text-body">
            Workshop planning at 10:00.
          </TabPanel>
          <TabPanel value="week" className="py-3 text-sm text-body">
            Three meetings and a review.
          </TabPanel>
        </Tabs>
      </div>
    </GallerySection>
  );
}
