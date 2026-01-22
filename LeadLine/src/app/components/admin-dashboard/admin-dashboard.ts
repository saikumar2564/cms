import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CallLogService, CallLog } from '../../services/call-log.service';
import { CustomerService, Customer } from '../../services/customer.service';
import { UserService } from '../../services/user.service';
import { Observable, map, combineLatest, of } from 'rxjs';

interface IndustryMetrics {
  name: string;
  totalCalls: number;
  demos: number;
  conversionRate: number;
  activeLeads: number;
}

interface StageMetrics {
  stage: string;
  count: number;
  percentage: number;
}

interface UserPerformance {
  userName: string;
  totalCalls: number;
  demos: number;
  conversionRate: number;
}

interface CustomerGrowth {
  period: string;
  count: number;
  cumulative: number;
}

@Component({
  selector: 'app-admin-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './admin-dashboard.html',
  styleUrls: ['./admin-dashboard.css']
})
export class AdminDashboardComponent implements OnInit {
  private callLogService = inject(CallLogService);
  private customerService = inject(CustomerService);
  private userService = inject(UserService);

  // Overall Metrics
  totalCustomers$: Observable<number> = of(0);
  totalCalls$: Observable<number> = of(0);
  totalDemos$: Observable<number> = of(0);
  overallConversionRate$: Observable<number> = of(0);
  activeLeads$: Observable<number> = of(0);
  closedWon$: Observable<number> = of(0);

  // Detailed Metrics
  industryMetrics$: Observable<IndustryMetrics[]> = of([]);
  stageDistribution$: Observable<StageMetrics[]> = of([]);
  userPerformance$: Observable<UserPerformance[]> = of([]);
  customerGrowth$: Observable<CustomerGrowth[]> = of([]);
  maxCumulative: number = 1;

  // Growth chart controls
  growthViewType: 'week' | 'month' = 'week';
  growthTimeRange: 'last30' | 'last90' | 'all' = 'last90';
  filteredGrowth: CustomerGrowth[] = [];

 ngOnInit() {
  const currentUser = this.userService.getLoggedInUser();
  console.log("👉 Current User from UserService:", currentUser);
  const userId = currentUser?._id; 

  if (!userId) {
    console.error(" No logged in user found. Cannot load dashboard.");
    return;
  }

  console.log("👉 Logged in UserId being used:", userId);

  const customers$ = this.customerService.getCustomers();
  const allCalls$ = this.callLogService.getCallsByUser(userId);
  const users$ = this.userService.getAllUsers();

  this.totalCustomers$ = customers$.pipe(map(c => c.length));

  this.totalCalls$ = allCalls$.pipe(map(c => c.length));

  this.totalDemos$ = allCalls$.pipe(
    map(c => c.filter(x => x.status === 'Demo Scheduled').length)
  );

  this.overallConversionRate$ = combineLatest([
    this.totalCalls$,
    this.totalDemos$
  ]).pipe(
    map(([total, demos]) =>
      total > 0 ? Math.round((demos / total) * 100 * 10) / 10 : 0
    )
  );

  this.activeLeads$ = customers$.pipe(
    map(c =>
      c.filter(x =>
        x.stage === 'In Progress' ||
        x.stage === 'Demo Scheduled' ||
        x.stage === 'Negotiation'
      ).length
    )
  );

  this.closedWon$ = customers$.pipe(
    map(c => c.filter(x => x.stage === 'Closed Won').length)
  );

  this.industryMetrics$ = combineLatest([allCalls$, customers$]).pipe(
    map(([calls, customers]) => {
      const metrics: Record<string, IndustryMetrics> = {};

      customers.forEach(customer => {
        const industry = customer.industry || 'Unknown';
        if (!metrics[industry]) {
          metrics[industry] = {
            name: industry,
            totalCalls: 0,
            demos: 0,
            conversionRate: 0,
            activeLeads: 0
          };
        }

        if (
          customer.stage === 'In Progress' ||
          customer.stage === 'Demo Scheduled' ||
          customer.stage === 'Negotiation'
        ) {
          metrics[industry].activeLeads++;
        }
      });

      calls.forEach(call => {
        const customer = customers.find(c => c._id === call.customerId);
        if (customer) {
          const industry = customer.industry || 'Unknown';
          metrics[industry].totalCalls++;
          if (call.status === 'Demo Scheduled') {
            metrics[industry].demos++;
          }
        }
      });

      Object.values(metrics).forEach(metric => {
        metric.conversionRate =
          metric.totalCalls > 0
            ? Math.round((metric.demos / metric.totalCalls) * 100 * 10) / 10
            : 0;
      });

      return Object.values(metrics).sort((a, b) => b.totalCalls - a.totalCalls);
    })
  );

  // ========== STAGE DISTRIBUTION ==========
  this.stageDistribution$ = customers$.pipe(
    map(customers => {
      const total = customers.length;
      const stages: Record<string, number> = {};

      customers.forEach(customer => {
        const stage = customer.stage || 'In Progress';
        stages[stage] = (stages[stage] || 0) + 1;
      });

      return Object.entries(stages)
        .map(([stage, count]) => ({
          stage,
          count,
          percentage:
            total > 0 ? Math.round((count / total) * 100) : 0
        }))
        .sort((a, b) => b.count - a.count);
    })
  );


  // ========== CUSTOMER GROWTH (RESTORED FULLY) ==========
  this.customerGrowth$ = customers$.pipe(
    map(customers => {
      const growthData: Record<string, number> = {};

      customers.forEach(customer => {
        const createLog = customer.auditLog?.find(log => log.action === 'create');
        if (!createLog) return;

        const date = new Date(createLog.timestamp);
        let key: string;

        if (this.growthViewType === 'week') {
          const dayOfWeek = date.getDay();
          const diff = date.getDate() - dayOfWeek + (dayOfWeek === 0 ? -6 : 1);
          const weekStart = new Date(date);
          weekStart.setDate(diff);
          weekStart.setHours(0, 0, 0, 0);

          key = weekStart.toISOString().split("T")[0];
        } else {
          key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
        }

        growthData[key] = (growthData[key] || 0) + 1;
      });

      const sortedKeys = Object.keys(growthData).sort();
      let cumulative = 0;

      const chartData = sortedKeys.map(key => {
        cumulative += growthData[key];

        let period: string;
        const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

        if (this.growthViewType === 'week') {
          const d = new Date(key);
          period = `${months[d.getMonth()]} ${d.getDate()}`;
        } else {
          const [year, month] = key.split("-");
          period = `${months[parseInt(month) - 1]} ${year}`;
        }

        return {
          period,
          count: growthData[key],
          cumulative,
          dateKey: key
        };
      });

      const now = new Date();
      let filtered = chartData;

      if (this.growthTimeRange === 'last30') {
        const cutoff = new Date(now.getTime() - 30 * 86400 * 1000);
        filtered = chartData.filter(item => new Date(item.dateKey) >= cutoff);
      }
      if (this.growthTimeRange === 'last90') {
        const cutoff = new Date(now.getTime() - 90 * 86400 * 1000);
        filtered = chartData.filter(item => new Date(item.dateKey) >= cutoff);
      }

      this.maxCumulative = cumulative || 1;
      this.filteredGrowth = filtered;

      return filtered;
    })
  );


  this.userPerformance$ = combineLatest([allCalls$, users$]).pipe(
    map(([calls, users]) => {
      const performance: Record<string, UserPerformance> = {};

      users.forEach(user => {
        performance[user._id] = {
          userName: user.displayName,
          totalCalls: 0,
          demos: 0,
          conversionRate: 0
        };
      });

      calls.forEach(call => {
        if (performance[call.userId]) {
          performance[call.userId].totalCalls++;
          if (call.status === 'Demo Scheduled') {
            performance[call.userId].demos++;
          }
        }
      });

      Object.values(performance).forEach(perf => {
        perf.conversionRate =
          perf.totalCalls > 0
            ? Math.round((perf.demos / perf.totalCalls) * 100 * 10) / 10
            : 0;
      });

      return Object.values(performance)
        .filter(p => p.totalCalls > 0)
        .sort((a, b) => b.totalCalls - a.totalCalls);
    })
  );
}


  onGrowthViewChange(viewType: 'week' | 'month') {
    this.growthViewType = viewType;
    this.ngOnInit();
  }

  onTimeRangeChange(range: 'last30' | 'last90' | 'all') {
    this.growthTimeRange = range;
    this.ngOnInit();
  }

  getGrowthBarWidth(cumulative: number): number {
    return (cumulative / this.maxCumulative) * 100;
  }

  getChartHeight(cumulative: number): number {
    return (cumulative / this.maxCumulative) * 100;
  }

  getNewCustomersCount(): number {
    return this.filteredGrowth.reduce((sum, d) => sum + d.count, 0);
  }

  getAveragePerPeriod(): number {
    const total = this.getNewCustomersCount();
    return this.filteredGrowth.length > 0 ? total / this.filteredGrowth.length : 0;
  }
}
