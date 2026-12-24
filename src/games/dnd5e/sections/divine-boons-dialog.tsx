'use client';

import * as React from 'react';

import { AddButton } from '@/components/ui/add-button';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/games/plugin-host';

import { EPIC_BOON_KEYS, type EpicBoonKey } from '../epic-boons';

interface DivineBoonsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAddBoon: (boon: { name: string; description: string }) => void;
}

export function DivineBoonsDialog({
  open,
  onOpenChange,
  onAddBoon,
}: DivineBoonsDialogProps) {
  const { t } = useTranslation();
  const [selectedBoon, setSelectedBoon] = React.useState<EpicBoonKey | ''>('');
  const [customBoonName, setCustomBoonName] = React.useState('');
  const [customBoonDesc, setCustomBoonDesc] = React.useState('');
  const [activeTab, setActiveTab] = React.useState<'official' | 'custom'>(
    'official',
  );

  const handleAddOfficial = () => {
    if (selectedBoon) {
      onAddBoon({
        name: t(selectedBoon),
        description: t(selectedBoon + 'Desc'),
      });
      setSelectedBoon('');
      onOpenChange(false);
    }
  };

  const handleAddCustom = () => {
    if (customBoonName.trim()) {
      onAddBoon({
        name: customBoonName.trim(),
        description: customBoonDesc.trim(),
      });
      setCustomBoonName('');
      setCustomBoonDesc('');
      onOpenChange(false);
    }
  };

  const handleClose = () => {
    setSelectedBoon('');
    setCustomBoonName('');
    setCustomBoonDesc('');
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle>{t('dnd.addDivineBoon')}</DialogTitle>
          <DialogDescription>{t('dnd.chooseEpicBoonDesc')}</DialogDescription>
        </DialogHeader>

        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as 'official' | 'custom')}
          className="mt-4"
        >
          <TabsList className="grid w-full grid-cols-2 max-md:h-auto">
            <TabsTrigger value="official" className="max-md:h-10">
              {t('dnd.officialBoons')}
            </TabsTrigger>
            <TabsTrigger value="custom" className="max-md:h-10">
              {t('dnd.customBoon')}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="official" className="mt-4 space-y-4">
            <div className="space-y-2">
              <Label>{t('dnd.selectEpicBoon')}</Label>
              <Select
                value={selectedBoon}
                onValueChange={(v) => setSelectedBoon(v as EpicBoonKey)}
              >
                <SelectTrigger>
                  <SelectValue placeholder={t('dnd.chooseABoon')} />
                </SelectTrigger>
                <SelectContent className="max-h-[300px] overflow-y-auto">
                  {EPIC_BOON_KEYS.map((key) => (
                    <SelectItem key={key} value={key}>
                      {t(key)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {selectedBoon && (
              <div className="bg-muted rounded-lg border p-4">
                <h4 className="mb-2 font-semibold">{t(selectedBoon)}</h4>
                <p className="text-muted-foreground text-sm">
                  {t(selectedBoon + 'Desc')}
                </p>
              </div>
            )}
          </TabsContent>

          <TabsContent value="custom" className="mt-4 space-y-4">
            <div className="space-y-2">
              <Label>{t('dnd.boonName')}</Label>
              <Input
                value={customBoonName}
                onChange={(e) => setCustomBoonName(e.target.value)}
                placeholder={t('dnd.boonNamePlaceholder')}
              />
            </div>
            <div className="space-y-2">
              <Label>{t('common.description')}</Label>
              <Textarea
                value={customBoonDesc}
                onChange={(e) => setCustomBoonDesc(e.target.value)}
                placeholder={t('dnd.boonDescriptionPlaceholder')}
                className="min-h-[100px]"
              />
            </div>
          </TabsContent>
        </Tabs>

        <DialogFooter className="mt-6">
          <Button variant="outline" onClick={handleClose}>
            {t('common.cancel')}
          </Button>
          <AddButton
            editing
            onClick={
              activeTab === 'official' ? handleAddOfficial : handleAddCustom
            }
            disabled={
              activeTab === 'official' ? !selectedBoon : !customBoonName.trim()
            }
          >
            {t('dnd.addBoon')}
          </AddButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
