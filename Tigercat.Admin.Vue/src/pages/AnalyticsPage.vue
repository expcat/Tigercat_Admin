<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { Button } from '@expcat/tigercat-vue/Button'
import { Card } from '@expcat/tigercat-vue/Card'
import { useRouter } from 'vue-router'
import { Text } from '@expcat/tigercat-vue/Text'
import { Statistic } from '@expcat/tigercat-vue/Statistic'
import { Progress } from '@expcat/tigercat-vue/Progress'
import { Segmented } from '@expcat/tigercat-vue/Segmented'
import { ButtonGroup } from '@expcat/tigercat-vue/ButtonGroup'
import { Pagination } from '@expcat/tigercat-vue/Pagination'
import { Table } from '@expcat/tigercat-vue/Table'
import { Skeleton } from '@expcat/tigercat-vue/Skeleton'
import { DatePicker } from '@expcat/tigercat-vue/DatePicker'
import { Tabs } from '@expcat/tigercat-vue/Tabs'
import { TabPane } from '@expcat/tigercat-vue/TabPane'
import {
  AreaChart,
  PieChart,
  FunnelChart,
  GaugeChart,
  HeatmapChart,
  RadarChart,
  ScatterChart,
  TreeMapChart,
  SunburstChart,
  OrgChart,
  ChartCanvas,
  ChartAxis,
  ChartGrid,
  ChartSeries,
  ChartLegend,
  ChartTooltip,
} from '../utils/lazyTigercat'
import { createLinearScale, createBandScale } from '@expcat/tigercat-core'
import type {
  SegmentedOption,
  LineChartDatum,
  PieChartDatum,
  FunnelChartDatum,
  RadarChartDatum,
  ScatterChartDatum,
  HeatmapChartDatum,
  TreeMapChartDatum,
  SunburstChartDatum,
  OrgChartNode,
  ChartSeriesPoint,
  ChartLegendItem,
  TableColumn,
  DatePickerInputDate,
} from '@expcat/tigercat-core'
import PageHeader from '../components/PageHeader.vue'
import MetricGrid from '../components/MetricGrid.vue'

function readHeatmapColors() {
  const styles = window.getComputedStyle(document.documentElement)
  const minColor = styles.getPropertyValue('--tiger-bg-hover').trim()
  const maxColor = styles.getPropertyValue('--tiger-primary').trim()
  return {
    minColor: /^#[0-9a-f]{6}$/i.test(minColor) ? minColor : '#dbeafe',
    maxColor: /^#[0-9a-f]{6}$/i.test(maxColor) ? maxColor : '#2563eb',
  }
}

// ── 时间范围与加载 ──────────────────────────────
const router = useRouter()
let loadingTimer: number | undefined
let heatmapThemeObserver: MutationObserver | undefined
const range = ref<string | number>('30')
const rangeOptions: SegmentedOption[] = [
  { value: '7', label: '近 7 天' },
  { value: '30', label: '近 30 天' },
  { value: '90', label: '近 90 天' },
]
const dateRange = ref<[DatePickerInputDate | null, DatePickerInputDate | null] | null>(null)
const loading = ref(true)
const heatmapColors = ref(readHeatmapColors())

const factor = computed(() => {
  if (dateRange.value?.[0] && dateRange.value[1]) {
    const [start, end] = dateRange.value.map((value) => new Date(value!))
    const days = Math.round((Date.UTC(end.getFullYear(), end.getMonth(), end.getDate()) - Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) / 86400000) + 1
    if (days > 0) return days / 30
  }
  return Number(range.value) / 30
})

function triggerLoading() {
  loading.value = true
  window.clearTimeout(loadingTimer)
  loadingTimer = window.setTimeout(() => {
    loading.value = false
  }, 420)
}
function handleRangeChange(value: string | number) {
  range.value = value
  dateRange.value = null
  page.value = 1
  triggerLoading()
}
function handleDateRangeChange(value: unknown) {
  dateRange.value = value as [DatePickerInputDate | null, DatePickerInputDate | null] | null
  page.value = 1
  triggerLoading()
}
function handleRefresh() {
  page.value = 1
  triggerLoading()
}
onMounted(() => {
  loadingTimer = window.setTimeout(() => {
    loading.value = false
  }, 500)
  const syncHeatmapColors = () => { heatmapColors.value = readHeatmapColors() }
  heatmapThemeObserver = new MutationObserver(syncHeatmapColors)
  heatmapThemeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })
  syncHeatmapColors()
})
onBeforeUnmount(() => {
  window.clearTimeout(loadingTimer)
  heatmapThemeObserver?.disconnect()
})

// ── KPI ────────────────────────────────────────
const kpis = computed(() => [
  { label: '访问量', value: Math.round(128400 * factor.value), suffix: '', percentage: 72 },
  { label: '转化率', value: 3.8, suffix: '%', percentage: 38 },
  { label: '订单数', value: Math.round(2360 * factor.value), suffix: '', percentage: 64 },
  { label: '收入', value: Math.round(486000 * factor.value), suffix: '元', percentage: 81 },
])

// ── 各类图表数据 ────────────────────────────────
const months = ['1月', '2月', '3月', '4月', '5月', '6月']
const baseTrend = [120, 200, 150, 260, 300, 260]
const areaData = computed<LineChartDatum[]>(() =>
  months.map((m, i) => ({ x: m, y: Math.round(baseTrend[i] * factor.value) })),
)

const donutData = computed<PieChartDatum[]>(() => [
  { value: Math.round(42 * factor.value), label: '直接访问' },
  { value: Math.round(28 * factor.value), label: '搜索引擎' },
  { value: Math.round(18 * factor.value), label: '社交媒体' },
  { value: Math.round(12 * factor.value), label: '推荐' },
])
const funnelData = computed<FunnelChartDatum[]>(() => [
  { label: '曝光', value: Math.round(1000 * factor.value) },
  { label: '点击', value: Math.round(620 * factor.value) },
  { label: '加购', value: Math.round(340 * factor.value) },
  { label: '下单', value: Math.round(180 * factor.value) },
  { label: '支付', value: Math.round(120 * factor.value) },
])

const gaugeValue = computed(() => Math.min(100, Math.round(68 * (factor.value > 1 ? 1.1 : factor.value < 1 ? 0.8 : 1))))

const radarData: RadarChartDatum[] = [
  { label: '性能', value: 80 },
  { label: '可用性', value: 90 },
  { label: '体验', value: 70 },
  { label: '安全', value: 85 },
  { label: '生态', value: 60 },
]

const scatterData: ScatterChartDatum[] = [
  { x: 12, y: 22, size: 8 },
  { x: 28, y: 46, size: 12 },
  { x: 42, y: 30, size: 10 },
  { x: 55, y: 68, size: 16 },
  { x: 70, y: 50, size: 9 },
  { x: 84, y: 78, size: 14 },
]

const heatmapX = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const heatmapY = ['00:00', '06:00', '12:00', '18:00']
const heatmapData = computed<HeatmapChartDatum[]>(() => {
  const out: HeatmapChartDatum[] = []
  heatmapY.forEach((y, yi) => {
    heatmapX.forEach((x, xi) => {
      out.push({ x, y, value: Math.round((((xi * 7 + yi * 13 + 20) % 90) + 5) * factor.value) })
    })
  })
  return out
})

const treeMapData = computed<TreeMapChartDatum[]>(() => [
  { label: '华东', value: Math.round(380 * factor.value) },
  { label: '华北', value: Math.round(260 * factor.value) },
  { label: '华南', value: Math.round(220 * factor.value) },
  { label: '西部', value: Math.round(140 * factor.value) },
])

const sunburstData = computed<SunburstChartDatum[]>(() => [
  {
    label: '线上',
    value: Math.round(400 * factor.value),
    children: [
      { label: 'App', value: Math.round(220 * factor.value) },
      { label: 'Web', value: Math.round(180 * factor.value) },
    ],
  },
  {
    label: '线下',
    value: Math.round(200 * factor.value),
    children: [
      { label: '门店', value: Math.round(120 * factor.value) },
      { label: '代理', value: Math.round(80 * factor.value) },
    ],
  },
])

const orgData: OrgChartNode = {
  id: 'root',
  label: '总部',
  title: 'CEO',
  children: [
    {
      id: 'tech',
      label: '技术中心',
      title: 'CTO',
      children: [
        { id: 'fe', label: '前端组' },
        { id: 'be', label: '后端组' },
      ],
    },
    {
      id: 'ops',
      label: '运营中心',
      title: 'COO',
      children: [
        { id: 'mkt', label: '市场组' },
        { id: 'sup', label: '客服组' },
      ],
    },
  ],
}

// ── 自定义图表（图表基元组合，点到为止）──────────
const CANVAS_W = 560
const CANVAS_H = 240
const CANVAS_PAD = 32
const CHART_GRID_CLASS = 'grid grid-cols-1 gap-6 lg:grid-cols-2'
const canvasWidth = ref(CANVAS_W)
const innerW = computed(() => Math.max(0, canvasWidth.value - CANVAS_PAD * 2))
const innerH = CANVAS_H - CANVAS_PAD * 2
const customLabels = ['1月', '2月', '3月', '4月', '5月', '6月']
const customValues = computed(() => [30, 52, 41, 67, 58, 72].map((v) => Math.round(v * factor.value)))
const xScale = computed(() =>
  createBandScale(customLabels, [0, innerW.value], { paddingInner: 0.3, paddingOuter: 0.2 }),
)
const yScale = computed(() => createLinearScale([0, Math.max(...customValues.value, 1)], [innerH, 0]))
const seriesPoints = computed<ChartSeriesPoint[]>(() =>
  customLabels.map((label, i) => ({
    x: (xScale.value.map(label) ?? 0) + (xScale.value.bandwidth ?? 0) / 2,
    y: yScale.value.map(customValues.value[i]) ?? 0,
    label,
    value: customValues.value[i],
  })),
)
const legendItems: ChartLegendItem[] = [{ index: 0, label: '月度转化', color: 'var(--tiger-primary)' }]

// ── 明细表 + 客户端分页 ─────────────────────────
const baseChannels = [
  { name: '直接访问', visits: 38400, orders: 920, conversion: 2.4, trend: '上升' },
  { name: '搜索引擎', visits: 31200, orders: 760, conversion: 2.1, trend: '上升' },
  { name: '社交媒体', visits: 24800, orders: 540, conversion: 1.8, trend: '持平' },
  { name: '邮件营销', visits: 12600, orders: 410, conversion: 3.2, trend: '上升' },
  { name: '付费广告', visits: 18900, orders: 620, conversion: 2.9, trend: '下降' },
  { name: '内容推荐', visits: 9800, orders: 280, conversion: 2.0, trend: '持平' },
  { name: '合作渠道', visits: 7400, orders: 190, conversion: 1.6, trend: '上升' },
  { name: '线下活动', visits: 4200, orders: 130, conversion: 2.7, trend: '下降' },
]
const tableColumns: TableColumn[] = [
  { key: 'channel', title: '渠道', cardTitle: true },
  { key: 'visits', title: '访问量', align: 'right' },
  { key: 'orders', title: '订单数', align: 'right' },
  { key: 'conversion', title: '转化率', align: 'right' },
  { key: 'trend', title: '趋势' },
]
const allRows = computed<Record<string, unknown>[]>(() =>
  baseChannels.map((c) => ({
    channel: c.name,
    visits: Math.round(c.visits * factor.value).toLocaleString(),
    orders: Math.round(c.orders * factor.value).toLocaleString(),
    conversion: `${c.conversion}%`,
    trend: c.trend,
  })),
)
const page = ref(1)
const pageSize = 5
const pagedRows = computed(() => {
  const start = (page.value - 1) * pageSize
  return allRows.value.slice(start, start + pageSize)
})
function handlePageChange(value: number) {
  page.value = value
}
</script>

<template>
  <div class="space-y-6">
    <PageHeader
      icon="trendingUp"
      title="数据分析"
      subtitle="示例数据：区间控制图表与渠道明细规模；能力、散点与组织图为固定示例"
      :tags="[
        { label: '示例数据', variant: 'success' },
        { label: 'BI', variant: 'primary' },
      ]"
    />

    <!-- 工具栏 -->
    <Card>
      <div class="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <Segmented
          :model-value="dateRange?.[0] && dateRange[1] ? '' : range"
          @update:model-value="handleRangeChange"
          :options="rangeOptions"
        />
        <div class="flex min-w-0 flex-wrap items-center gap-3">
          <DatePicker
            class="w-full max-w-56"
            :model-value="dateRange"
            @update:model-value="handleDateRangeChange"
            range
            placeholder="自定义区间"
            clearable
          />
          <ButtonGroup>
            <Button variant="outline" @click="handleRefresh">刷新</Button>
            <Button variant="outline" @click="router.push('/reports')">系统统计报表</Button>
          </ButtonGroup>
        </div>
      </div>
    </Card>

    <!-- KPI -->
    <MetricGrid :columns="4">
      <Card v-for="kpi in kpis" :key="kpi.label">
        <Skeleton v-if="loading" :rows="2" />
        <template v-else>
          <!-- 窄屏两列时数值降一档字号，更长的数值仍按组件默认规则换行 -->
          <Statistic
            class="max-sm:[&>div:last-child]:text-xl"
            :title="kpi.label"
            :value="kpi.value"
            :suffix="kpi.suffix"
            group-separator
          />
          <div class="mt-3">
            <Progress :percentage="kpi.percentage" />
          </div>
        </template>
      </Card>
    </MetricGrid>

    <!-- 核心趋势：KPI 之后直接展示 -->
    <Card>
      <template #header><Text weight="bold">访问趋势</Text></template>
      <Skeleton v-if="loading" :rows="4" />
      <AreaChart v-else :data="areaData" :height="240" responsive curve="monotone" />
    </Card>

    <!-- 展示型图表按主题分组收纳，只挂载当前页签内的图表 -->
    <Tabs default-active-key="traffic" destroy-inactive-tab-pane aria-label="图表分组">
      <TabPane tab-key="traffic" label="流量">
        <div :class="CHART_GRID_CLASS">
          <Card>
            <template #header><Text weight="bold">流量构成</Text></template>
            <Skeleton v-if="loading" :rows="4" />
            <PieChart
              v-else
              :data="donutData"
              :height="240"
              responsive
              :inner-radius-ratio="0.6"
              center-value="100%"
              center-label="渠道占比"
              :show-legend="true"
            />
          </Card>

          <Card>
            <template #header><Text weight="bold">渠道层级构成</Text></template>
            <Skeleton v-if="loading" :rows="4" />
            <SunburstChart v-else :data="sunburstData" :height="240" />
          </Card>
        </div>
      </TabPane>

      <TabPane tab-key="conversion" label="转化">
        <div :class="CHART_GRID_CLASS">
          <Card>
            <template #header><Text weight="bold">转化漏斗</Text></template>
            <Skeleton v-if="loading" :rows="4" />
            <FunnelChart v-else :data="funnelData" :height="240" responsive />
          </Card>

          <Card>
            <template #header><Text weight="bold">目标达成率</Text></template>
            <Skeleton v-if="loading" :rows="4" />
            <GaugeChart v-else :value="gaugeValue" :min="0" :max="100" :height="240" />
          </Card>
        </div>
      </TabPane>

      <TabPane tab-key="distribution" label="分布">
        <div :class="CHART_GRID_CLASS">
          <Card>
            <template #header><Text weight="bold">访问分布</Text></template>
            <Skeleton v-if="loading" :rows="4" />
            <ScatterChart v-else :data="scatterData" :height="240" />
          </Card>

          <Card>
            <template #header><Text weight="bold">活跃热力</Text></template>
            <Skeleton v-if="loading" :rows="4" />
            <HeatmapChart
              v-else
              :data="heatmapData"
              :x-labels="heatmapX"
              :y-labels="heatmapY"
              :height="240"
              :min-color="heatmapColors.minColor"
              :max-color="heatmapColors.maxColor"
            />
          </Card>

          <Card class="lg:col-span-2">
            <template #header><Text weight="bold">区域份额</Text></template>
            <Skeleton v-if="loading" :rows="4" />
            <TreeMapChart v-else :data="treeMapData" :height="240" />
          </Card>
        </div>
      </TabPane>

      <TabPane tab-key="others" label="其他">
        <div :class="CHART_GRID_CLASS">
          <Card>
            <template #header><Text weight="bold">能力雷达</Text></template>
            <Skeleton v-if="loading" :rows="4" />
            <RadarChart v-else :data="radarData" :height="240" />
          </Card>

          <Card>
            <template #header><Text weight="bold">自定义图表（图表基元组合）</Text></template>
            <Skeleton v-if="loading" :rows="4" />
            <template v-else>
              <div class="h-60">
                <ChartCanvas
                  :width="CANVAS_W"
                  :height="CANVAS_H"
                  :padding="CANVAS_PAD"
                  title="月度转化趋势"
                  @resolved-size-change="canvasWidth = $event.width"
                >
                  <ChartGrid :x-scale="xScale" :y-scale="yScale" />
                  <ChartAxis orientation="bottom" :scale="xScale" :y="innerH" />
                  <ChartAxis orientation="left" :scale="yScale" />
                  <ChartSeries :data="seriesPoints" name="月度转化" type="line" color="var(--tiger-primary)">
                    <polyline :points="seriesPoints.map(({ x, y }) => `${x},${y}`).join(' ')" :stroke-width="2" />
                    <circle v-for="point in seriesPoints" :key="point.label" :cx="point.x" :cy="point.y" :r="3" fill="var(--tiger-primary)">
                      <title>{{ point.label }}：{{ point.value }}</title>
                    </circle>
                  </ChartSeries>
                  <ChartTooltip content="月度转化趋势" :open="false" />
                </ChartCanvas>
              </div>
              <ChartLegend :items="legendItems" class="mt-2" />
            </template>
          </Card>

          <Card class="lg:col-span-2">
            <template #header><Text weight="bold">组织 / 渠道分布</Text></template>
            <!-- OrgChart 固有宽度为 784（4 × 160 + 3 × 32 + 2 × 24），容器窄于它时在容器内横滚并显示提示 -->
            <Skeleton v-if="loading" :rows="4" />
            <div v-else class="@container">
              <Text class="mb-2 hidden @max-[784px]:block" size="sm" color="secondary">左右滑动查看完整组织图</Text>
              <div class="overflow-x-auto">
                <OrgChart :data="orgData" :width="640" :height="320" />
              </div>
            </div>
          </Card>
        </div>
      </TabPane>
    </Tabs>

    <!-- 明细表 -->
    <Card>
        <template #header><Text weight="bold">渠道明细</Text></template>
      <Skeleton v-if="loading" :rows="6" />
      <template v-else>
        <Table :columns="tableColumns" :data-source="pagedRows" :pagination="false" responsive-mode="card" card-breakpoint="md" striped />
        <div class="mt-4 flex justify-end">
          <Pagination
            :current="page"
            :total="allRows.length"
            :page-size="pageSize"
            @update:current="handlePageChange"
          />
        </div>
      </template>
    </Card>
  </div>
</template>
