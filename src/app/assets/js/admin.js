/**
 * VidRush - Admin Dashboard Analytics
 */

document.addEventListener('DOMContentLoaded', () => {
    Auth.init();
    if (!Auth.requireAuth()) return;
    if (Auth.user && Auth.user.role !== 'admin') {
        Toast.error('Access denied. Administrator privileges required.');
        setTimeout(() => window.location.href = 'index.html', 1200);
        return;
    }
    AdminDashboard.init();
});

const AdminDashboard = {
    async init() {
        this.bindEvents();
        this.loadStats();
        this.checkPendingTasksBadge();
        this.checkDeploymentUpdates();
        this.checkInquiriesBadge();

        // Restore active tab from URL hash on page load/refresh
        const initialTab = (window.location.hash || '').replace('#', '');
        if (initialTab && document.querySelector(`[data-tab="${initialTab}"]`)) {
            this.switchTab(initialTab);
        } else {
            this.switchTab('overview');
        }
    },

    async checkPendingTasksBadge() {
        try {
            const data = await apiGet('/api/admin_rewards.php?action=submissions&status=pending');
            const badge = document.getElementById('admin-pending-task-badge');
            if (badge) {
                if (data.pending_count > 0) {
                    badge.textContent = data.pending_count;
                    badge.style.display = 'inline-block';
                } else {
                    badge.style.display = 'none';
                }
            }
        } catch(e) {}
    },

    async checkInquiriesBadge() {
        try {
            const res = await apiGet('/api/admin.php?action=inquiries&status=unread');
            const badge = document.getElementById('admin-inquiries-badge');
            if (badge) {
                const count = res.unread_count || (res.inquiries ? res.inquiries.length : 0);
                if (count > 0) {
                    badge.textContent = count;
                    badge.style.display = 'inline-block';
                } else {
                    badge.style.display = 'none';
                }
            }
        } catch(e) {}
    },

    async checkDeploymentUpdates() {
        try {
            const res = await apiGet('/api/admin_deploy.php?action=status');
            const badge = document.getElementById('admin-deploy-updates-badge');
            if (badge && res.behind_count > 0) {
                badge.textContent = `${res.behind_count} NEW`;
                badge.style.display = 'inline-block';
            } else if (badge) {
                badge.style.display = 'none';
            }
        } catch(e) {}
    },

    toggleMobileSidebar(force) {
        const sidebar = document.getElementById('sidebar');
        const backdrop = document.getElementById('sidebar-backdrop');
        if (!sidebar) return;
        const isOpen = force !== undefined ? force : !sidebar.classList.contains('mobile-open');
        if (isOpen) {
            sidebar.classList.add('mobile-open');
            if (backdrop) backdrop.classList.add('active');
        } else {
            sidebar.classList.remove('mobile-open');
            if (backdrop) backdrop.classList.remove('active');
        }
    },

    switchTab(target) {
        // Rewards, task bounties and referrals have ended: their sections are hidden
        if (['referrals', 'tasks', 'task-approvals'].includes(target)) target = 'overview';
        this.toggleMobileSidebar(false);
        document.querySelectorAll('[data-tab-content]').forEach(c => c.classList.add('hidden'));
        document.querySelectorAll('[data-tab]').forEach(t => t.classList.remove('active'));
        
        const contentEl = document.querySelector(`[data-tab-content="${target}"]`);
        const tabEl = document.querySelector(`[data-tab="${target}"]`);
        if (contentEl) contentEl.classList.remove('hidden');
        if (tabEl) tabEl.classList.add('active');

        // Persist tab in URL hash without scrolling
        if (history.replaceState) {
            history.replaceState(null, null, '#' + target);
        } else {
            window.location.hash = target;
        }

        if (target === 'overview')       this.loadStats();
        if (target === 'users')          this.loadUsers();
        if (target === 'videos')         this.loadVideosTab();
        if (target === 'task-approvals') this.loadSubmissions();
        if (target === 'inquiries')      this.loadInquiries();
        if (target === 'tasks')          this.loadTasks();
        if (target === 'referrals')      this.loadReferrals();
        if (target === 'plans')          this.loadPlans();
        if (target === 'vps')            this.loadVpsStats();
        if (target === 'logs')           this.loadLogs();
        if (target === 'settings')       this.loadSettings();
        if (target === 'presets')        this.loadPresetsTab();
        if (target === 'deployments')    this.loadDeploymentTab();
        if (target === 'image-presets')  this.loadImagePresetsTab();
    },

    bindEvents() {
        document.querySelectorAll('[data-action="logout"]').forEach(el => {
            el.addEventListener('click', () => Auth.logout());
        });

        const menuBtn = document.getElementById('menu-toggle');
        const sidebar = document.getElementById('sidebar');
        if (menuBtn && sidebar) {
            menuBtn.addEventListener('click', () => sidebar.classList.toggle('open'));
        }

        // Tab navigation
        document.querySelectorAll('[data-tab]').forEach(tab => {
            tab.addEventListener('click', () => {
                this.switchTab(tab.dataset.tab);
            });
        });
    },

    async loadStats() {
        try {
            const data = await apiGet('/api/admin.php?action=stats');
            this.renderFinancials(data.financials);
            this.renderStats(data.stats);
            this.renderRecentVideos(data.recent_videos);
            this.renderRecentUsers(data.recent_users);
            this.renderLogs(data.recent_logs);
            if (typeof lucide !== 'undefined') lucide.createIcons();
        } catch(e) {
            Toast.error('Failed to load admin stats: ' + e.message);
        }
    },

    renderFinancials(fin) {
        if (!fin) return;
        const totalRevPkr = document.getElementById('stat-total-revenue-pkr');
        const revUsdBadge = document.getElementById('stat-revenue-usd-badge');
        const todayRevPkr = document.getElementById('stat-today-revenue-pkr');
        const mrrPkr      = document.getElementById('stat-mrr-pkr');
        const mrrUsdBadge = document.getElementById('stat-mrr-usd-badge');
        const paidSub     = document.getElementById('stat-paid-subscribers');
        const circulating = document.getElementById('stat-circulating-credits');

        const pkrVal      = Number(fin.total_revenue_pkr || 0);
        const usdVal      = Number(fin.total_revenue_usd || 0);
        const mrrPkrVal   = Number(fin.mrr_pkr || 0);
        const mrrUsdVal   = Number(fin.mrr_usd || 0);
        const todayPkrVal = Number(fin.today_revenue_pkr || 0);

        if (totalRevPkr) totalRevPkr.textContent = `Rs. ${pkrVal.toLocaleString()} PKR`;
        if (revUsdBadge) revUsdBadge.textContent = `$${usdVal.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})} USD`;
        if (todayRevPkr) todayRevPkr.textContent = `Today: Rs. ${todayPkrVal.toLocaleString()} PKR`;
        if (mrrPkr)      mrrPkr.textContent      = `Rs. ${mrrPkrVal.toLocaleString()} /mo`;
        if (mrrUsdBadge) mrrUsdBadge.textContent = `$${mrrUsdVal.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}/mo`;
        if (paidSub)     paidSub.textContent     = `${fin.paid_subscribers_count || 0}`;
        if (circulating) circulating.textContent = `${Number(fin.total_credits_in_users || 0).toLocaleString()}`;
    },

    renderStats(stats) {
        if (!stats) return;
        const mapping = {
            'stat-total-users':    stats.total_users,
            'stat-total-videos':   stats.total_videos,
            'stat-completed':      stats.completed_videos,
            'stat-failed':         stats.failed_videos,
            'stat-today-videos':   stats.videos_today,
            'stat-today-users':    stats.users_today,
            'stat-avg-gen':        stats.avg_gen_time_sec ? Math.round(stats.avg_gen_time_sec) + 's' : 'N/A',
            'stat-pending':        stats.pending_jobs,
        };
        Object.entries(mapping).forEach(([id, val]) => {
            const el = document.getElementById(id);
            if (el) el.textContent = val ?? '0';
        });
    },

    renderRecentVideos(videos) {
        const tbody = document.getElementById('recent-videos-body');
        if (!tbody || !videos) return;
        tbody.innerHTML = videos.map(v => `
            <tr style="cursor:pointer" onclick="AdminDashboard.openLogsModal('${v.id}')" title="Click to view live console logs">
                <td><span class="truncate" style="max-width:200px;display:inline-block" title="${escapeHtml(v.title || v.topic)}">${escapeHtml(String(v.title || v.topic || '').slice(0, 40))}${String(v.title || v.topic || '').length > 40 ? '...' : ''}</span></td>
                <td>${escapeHtml(v.user_name || 'N/A')}</td>
                <td><span class="video-status-badge status-${escapeHtml(v.status)}">${escapeHtml(v.status)}</span></td>
                <td>${formatDate(v.created_at)}</td>
            </tr>
        `).join('');
    },

    renderRecentUsers(users) {
        const tbody = document.getElementById('recent-users-body');
        if (!tbody || !users) return;
        tbody.innerHTML = users.map(u => {
            const pricePkr = Number(u.plan_price_pkr || 0);
            const isPaid = pricePkr > 0 || Number(u.plan_price || 0) > 0;
            const planText = u.plan_name ? `${escapeHtml(u.plan_name)} • ${isPaid ? 'Rs. ' + pricePkr.toLocaleString() + ' PKR' : 'Free'}` : 'Starter • Free';

            return `
                <tr>
                    <td>
                        <div style="font-weight:700; color:#fff">${escapeHtml(u.name || 'User')}</div>
                        <div style="font-size:0.72rem; color:var(--text-muted); font-family:monospace">${escapeHtml(u.email)}</div>
                    </td>
                    <td>
                        <span class="badge" style="background:${isPaid ? 'rgba(190,255,0,0.15)' : 'rgba(255,255,255,0.06)'}; color:${isPaid ? 'var(--primary)' : 'var(--text-secondary)'}; font-weight:700; border:1px solid ${isPaid ? 'rgba(190,255,0,0.3)' : 'transparent'}; font-size:0.72rem;">
                            ${planText}
                        </span>
                    </td>
                    <td><span class="badge" style="background:var(--${u.role==='admin'?'accent':'primary'}); color:#000; font-weight:700">${u.role.toUpperCase()}</span></td>
                    <td style="font-size:0.75rem; color:var(--text-muted)">${formatDate(u.created_at)}</td>
                </tr>
            `;
        }).join('');
    },

    renderLogs(logs, tbodyId = 'logs-body') {
        const tbody = document.getElementById(tbodyId);
        if (!tbody || !logs) return;
        const colors = { error: 'var(--danger)', warning: 'var(--warning)', info: 'var(--info)', debug: 'var(--text-muted)' };
        tbody.innerHTML = logs.map(l => `
            <tr>
                <td style="color:${colors[l.level] || 'inherit'};font-weight:600">${escapeHtml(String(l.level || '').toUpperCase())}</td>
                <td>${escapeHtml(l.context || '-')}</td>
                <td>${escapeHtml(l.message)}</td>
                <td>${formatDate(l.created_at)}</td>
            </tr>
        `).join('');
    },

    userSearchTimeout: null,
    cachedUsers: [],
    cachedPlans: [],

    filterUsersDebounced() {
        if (this.userSearchTimeout) clearTimeout(this.userSearchTimeout);
        this.userSearchTimeout = setTimeout(() => this.loadUsers(), 300);
    },

    async loadUsers() {
        const search = document.getElementById('user-search-input')?.value?.trim() || '';
        const role   = document.getElementById('user-role-filter')?.value || '';
        const planId = document.getElementById('user-plan-filter')?.value || '';

        const tbody = document.getElementById('users-body');
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:2rem"><div class="spinner" style="margin:0 auto"></div></td></tr>`;
        }

        try {
            const params = new URLSearchParams();
            if (search) params.append('search', search);
            if (role)   params.append('role', role);
            if (planId) params.append('plan_id', planId);

            const data = await apiGet(`/api/users.php?${params.toString()}`);
            this.cachedUsers = data.users || [];
            this.cachedPlans = data.plans || [];

            // Populate plan filter options if empty
            const planFilter = document.getElementById('user-plan-filter');
            if (planFilter && planFilter.options.length <= 1 && this.cachedPlans.length > 0) {
                planFilter.innerHTML = `<option value="">All Plans</option>` + this.cachedPlans.map(p =>
                    `<option value="${p.id}">${p.name} (Rs. ${Number(p.price_pkr || 0).toLocaleString()} PKR)</option>`
                ).join('');
            }

            this.renderUsersTable(this.cachedUsers);
        } catch(e) {
            Toast.error('Failed to load users: ' + e.message);
            if (tbody) tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;color:var(--danger)">Error: ${escapeHtml(e.message)}</td></tr>`;
        }
    },

    renderUsersTable(users) {
        const tbody = document.getElementById('users-body');
        if (!tbody) return;

        if (users.length === 0) {
            tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:2rem;color:var(--text-muted)">No users found matching your search.</td></tr>`;
            return;
        }

        tbody.innerHTML = users.map(u => {
            const pricePkr = Number(u.plan_price_pkr || 0);
            const isPaid = pricePkr > 0 || Number(u.plan_price || 0) > 0;
            const planLabel = u.plan_name ? `${escapeHtml(u.plan_name)} • ${isPaid ? 'Rs. ' + pricePkr.toLocaleString() : 'Free'}` : 'Starter • Free';

            return `
                <tr>
                    <td style="font-weight:700; color:var(--text-muted)">#${u.id}</td>
                    <td>
                        <div style="display:flex; align-items:center; gap:8px">
                            <div style="width:28px; height:28px; border-radius:50%; background:var(--primary); color:#000; font-weight:800; display:flex; align-items:center; justify-content:center; font-size:0.75rem">
                                ${(u.name || u.email || 'U')[0].toUpperCase()}
                            </div>
                            <div>
                                <div style="font-weight:600">${escapeHtml(u.name || 'User')}</div>
                                <div style="font-size:0.72rem; color:var(--text-muted)">${escapeHtml(u.email)}</div>
                            </div>
                        </div>
                    </td>
                    <td>
                        <span class="badge" style="background:var(--${u.role==='admin'?'accent':'primary'}); color:#000; font-weight:700">
                            ${u.role.toUpperCase()}
                        </span>
                    </td>
                    <td>
                        <span style="font-size:0.78rem; font-weight:700; background:${isPaid ? 'rgba(190,255,0,0.12)' : 'rgba(255,255,255,0.06)'}; color:${isPaid ? 'var(--primary)' : 'var(--text-secondary)'}; padding:3px 8px; border-radius:4px; border:1px solid ${isPaid ? 'rgba(190,255,0,0.3)' : 'var(--border)'}">
                            ${planLabel}
                        </span>
                    </td>
                    <td>${u.video_count || 0}</td>
                    <td>
                        <span class="badge" style="background:${u.is_active ? 'rgba(16,185,129,0.15); color:#10B981' : 'rgba(239,68,68,0.15); color:#EF4444'}; font-weight:600">
                            ${u.is_active ? 'Active' : 'Disabled'}
                        </span>
                    </td>
                    <td style="font-size:0.75rem; color:var(--text-muted)">${formatDate(u.created_at)}</td>
                    <td style="text-align:right">
                        <div style="display:flex; justify-content:flex-end; gap:6px">
                            <button class="btn btn-ghost btn-sm" onclick="AdminDashboard.openUserModal(${u.id})" title="Edit User" style="padding:4px 8px; font-size:0.75rem">
                                <i data-lucide="edit-3" class="icon-xs"></i>
                            </button>
                            <button class="btn btn-ghost btn-sm" onclick="AdminDashboard.toggleUserStatus(${u.id}, ${u.is_active ? 0 : 1})" style="padding:4px 8px; font-size:0.75rem; color:var(--${u.is_active ? 'danger' : 'success'})" title="${u.is_active ? 'Disable' : 'Enable'} User">
                                <i data-lucide="${u.is_active ? 'user-x' : 'user-check'}" class="icon-xs"></i>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');

        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    openUserModal(userId) {
        const u = this.cachedUsers.find(user => user.id == userId);
        if (!u) return;

        document.getElementById('edit-user-id').value = u.id;
        document.getElementById('edit-user-name').value = u.name || '';
        document.getElementById('edit-user-email').value = u.email || '';
        document.getElementById('edit-user-credits').value = u.credits ?? 10;
        document.getElementById('edit-user-current-credits').textContent = u.credits ?? 0;
        document.getElementById('edit-user-role').value = u.role || 'user';
        document.getElementById('edit-user-status').value = u.is_active ? '1' : '0';
        document.getElementById('edit-user-password').value = '';

        // Populate plans dropdown
        const planSelect = document.getElementById('edit-user-plan');
        if (planSelect && this.cachedPlans.length > 0) {
            planSelect.innerHTML = this.cachedPlans.map(p =>
                `<option value="${p.id}" ${p.id == u.plan_id ? 'selected' : ''}>${p.name} ($${p.price})</option>`
            ).join('');
        }

        document.getElementById('user-modal-title').textContent = `Edit User #${u.id} (${u.name})`;
        document.getElementById('user-modal')?.classList.remove('hidden');

        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    closeUserModal() {
        document.getElementById('user-modal')?.classList.add('hidden');
    },

    adjustCredits(delta) {
        const input = document.getElementById('edit-user-credits');
        if (!input) return;
        const current = parseInt(input.value || '0', 10);
        input.value = Math.max(0, current + delta);
    },

    async saveUser() {
        const btn = document.getElementById('btn-save-user');
        if (btn) btn.disabled = true;

        const payload = {
            id: document.getElementById('edit-user-id')?.value,
            name: document.getElementById('edit-user-name')?.value?.trim(),
            email: document.getElementById('edit-user-email')?.value?.trim(),
            credits: parseInt(document.getElementById('edit-user-credits')?.value || '0', 10),
            plan_id: parseInt(document.getElementById('edit-user-plan')?.value || '1', 10),
            role: document.getElementById('edit-user-role')?.value,
            is_active: parseInt(document.getElementById('edit-user-status')?.value || '1', 10),
            password: document.getElementById('edit-user-password')?.value?.trim() || ''
        };

        try {
            await apiPost('/api/users.php?action=update', payload);
            Toast.success('User updated successfully!');
            this.closeUserModal();
            await this.loadUsers();
        } catch(e) {
            Toast.error('Save failed: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    async deleteUser(userId, name) {
        if (!confirm(`Are you sure you want to permanently delete user "${name}" (ID #${userId})?`)) return;

        try {
            await apiPost('/api/users.php?action=delete', { id: userId });
            Toast.success(`User #${userId} deleted successfully.`);
            await this.loadUsers();
        } catch(e) {
            Toast.error('Delete failed: ' + e.message);
        }
    },

    // =========================================================================
    // PLANS & PRICING MANAGEMENT
    // =========================================================================

    async loadPlans() {
        const cardsGrid = document.getElementById('plans-cards-grid');
        const tbody = document.getElementById('plans-table-body');

        if (cardsGrid) cardsGrid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:2rem"><div class="spinner" style="margin:0 auto"></div></div>`;

        try {
            const data = await apiGet('/api/plans.php');
            this.cachedPlans = data.plans || [];
            this.renderPlans(this.cachedPlans);
        } catch(e) {
            Toast.error('Failed to load plans: ' + e.message);
        }
    },

    renderPlans(plans) {
        const cardsGrid = document.getElementById('plans-cards-grid');
        const tbody = document.getElementById('plans-table-body');

        if (cardsGrid) {
            if (plans.length === 0) {
                cardsGrid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:2rem;color:var(--text-muted)">No plans created yet. Click "Create New Plan" to add one.</div>`;
            } else {
                cardsGrid.innerHTML = plans.map(p => `
                    <div class="pricing-card ${p.badge ? 'featured' : ''}" style="position:relative; display:flex; flex-direction:column; justify-content:space-between; background:var(--surface); border:1px solid ${p.is_default ? 'var(--primary)' : 'var(--border)'}; border-radius:var(--r-md); padding:1.5rem">
                        ${p.badge ? `<div class="popular-badge"><i data-lucide="sparkles" class="icon-xs"></i> ${p.badge}</div>` : ''}
                        
                        <div>
                            <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:0.75rem">
                                <div>
                                    <h3 class="pricing-title" style="font-size:1.2rem; font-weight:800; margin:0">${p.name}</h3>
                                    ${p.is_default ? `<span style="font-size:0.7rem; color:var(--primary); font-weight:700; text-transform:uppercase; letter-spacing:0.05em">★ Default Signup Tier</span>` : ''}
                                </div>
                                <span class="badge" style="background:${p.is_active ? 'rgba(16,185,129,0.15); color:#10B981' : 'rgba(239,68,68,0.15); color:#EF4444'}">
                                    ${p.is_active ? 'Active' : 'Disabled'}
                                </span>
                            </div>

                            <div class="pricing-price" style="margin:1rem 0 0.5rem">
                                $${p.price.toFixed(2)}<span style="font-size:0.85rem; color:var(--text-muted)"> / ${p.billing_cycle}</span>
                                <div style="font-size:0.95rem; color:var(--primary); font-weight:800; margin-top:2px">
                                    Rs ${(p.price_pkr || 0).toLocaleString()} PKR
                                </div>
                            </div>

                            <div style="background:rgba(255,255,255,0.03); border:1px solid var(--border); border-radius:6px; padding:8px 12px; margin-bottom:1rem; display:flex; flex-direction:column; gap:6px">
                                <div style="display:flex; justify-content:space-between; align-items:center">
                                    <span style="font-size:0.78rem; color:var(--text-muted)">Max Video Length:</span>
                                    <span style="font-size:0.82rem; font-weight:700; color:#fff">${p.max_video_duration_mins || 45} Mins</span>
                                </div>
                                <div style="display:flex; justify-content:space-between; align-items:center">
                                    <span style="font-size:0.78rem; color:var(--text-muted)">Daily Video Quota:</span>
                                    <span style="font-size:0.82rem; font-weight:700; color:#10B981">${(parseFloat(p.daily_duration_limit_hours) || 5.0).toFixed(1)} Hours/Day (${Math.round((parseFloat(p.daily_duration_limit_hours) || 5.0) * 60)} mins)</span>
                                </div>
                            </div>

                            <ul class="pricing-features" style="list-style:none; padding:0; margin:0 0 1.5rem; display:flex; flex-direction:column; gap:8px">
                                ${(p.features_list || []).map(f => `
                                    <li style="display:flex; align-items:center; gap:8px; font-size:0.82rem; color:var(--text-secondary)">
                                        <i data-lucide="check" style="width:14px; height:14px; color:var(--success); flex-shrink:0"></i>
                                        <span>${f}</span>
                                    </li>
                                `).join('')}
                            </ul>
                        </div>

                        <div style="border-top:1px solid var(--border); padding-top:1rem; display:flex; gap:6px; flex-wrap:wrap">
                            <button class="btn btn-ghost btn-sm" onclick="AdminDashboard.openPlanModal(${p.id})" style="flex:1; border:1px solid var(--border); font-size:0.78rem">
                                <i data-lucide="edit-2" class="icon-xs"></i> Edit
                            </button>
                            ${!p.is_default ? `
                            <button class="btn btn-ghost btn-sm" onclick="AdminDashboard.setDefaultPlan(${p.id})" title="Set as default plan for new users" style="border:1px solid var(--border); font-size:0.78rem">
                                <i data-lucide="check-circle" class="icon-xs"></i> Set Default
                            </button>
                            <button class="btn btn-ghost btn-sm" onclick="AdminDashboard.deletePlan(${p.id}, '${p.name}')" title="Delete Plan" style="border:1px solid rgba(239,68,68,0.3); color:#EF4444; font-size:0.78rem">
                                <i data-lucide="trash" class="icon-xs"></i>
                            </button>` : ''}
                        </div>
                    </div>
                `).join('');
            }
        }

        if (tbody) {
            tbody.innerHTML = plans.map(p => `
                <tr>
                    <td style="font-weight:700; color:var(--text-muted)">${p.sort_order}</td>
                    <td style="font-weight:700">
                        ${p.name} ${p.badge ? `<span class="badge" style="background:var(--accent); color:#000; font-size:0.65rem; margin-left:6px">${p.badge}</span>` : ''}
                    </td>
                    <td>
                        <div>$${p.price.toFixed(2)} USD</div>
                        <div style="font-size:0.75rem; color:var(--primary)">Rs ${(p.price_pkr || 0).toLocaleString()} PKR</div>
                    </td>
                    <td><strong style="color:var(--primary)">${p.credits}</strong> cr</td>
                    <td>
                        <div style="font-size:0.8rem; font-weight:700; color:#10B981">${(parseFloat(p.daily_duration_limit_hours) || 5.0).toFixed(1)}h/day total</div>
                        <div style="font-size:0.75rem; color:var(--text-muted)">Max ${p.max_video_duration_mins || 45}m / video</div>
                    </td>
                    <td>${p.user_count || 0} users</td>
                    <td>${p.is_default ? '<span style="color:var(--success); font-weight:700">✓ Default</span>' : '<span style="color:var(--text-muted)">No</span>'}</td>
                    <td>
                        <span class="badge" style="background:${p.is_active ? 'rgba(16,185,129,0.15); color:#10B981' : 'rgba(239,68,68,0.15); color:#EF4444'}">
                            ${p.is_active ? 'Active' : 'Disabled'}
                        </span>
                    </td>
                    <td style="text-align:right">
                        <div style="display:flex; justify-content:flex-end; gap:6px">
                            <button class="btn btn-ghost btn-sm" onclick="AdminDashboard.openPlanModal(${p.id})" style="border:1px solid var(--border); padding:3px 8px; font-size:0.75rem">
                                Edit
                            </button>
                            ${!p.is_default ? `
                            <button class="btn btn-ghost btn-sm" onclick="AdminDashboard.deletePlan(${p.id}, '${p.name}')" style="border:1px solid rgba(239,68,68,0.3); color:#EF4444; padding:3px 8px; font-size:0.75rem">
                                Delete
                            </button>` : ''}
                        </div>
                    </td>
                </tr>
            `).join('');
        }

        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    openPlanModal(planId = null) {
        document.getElementById('edit-plan-id').value = planId || '';

        if (planId) {
            const p = this.cachedPlans.find(plan => plan.id == planId);
            if (!p) return;

            document.getElementById('plan-modal-title').textContent = `Edit Plan: ${p.name}`;
            document.getElementById('edit-plan-name').value = p.name || '';
            document.getElementById('edit-plan-badge').value = p.badge || '';
            document.getElementById('edit-plan-price').value = p.price ?? 0;
            document.getElementById('edit-plan-price-pkr').value = p.price_pkr ?? 0;
            document.getElementById('edit-plan-cycle').value = p.billing_cycle || 'monthly';
            document.getElementById('edit-plan-credits').value = p.credits ?? 10;
            document.getElementById('edit-plan-daily-hours').value = p.daily_duration_limit_hours ?? 5.0;
            document.getElementById('edit-plan-max-duration').value = p.max_video_duration_mins ?? 45;
            document.getElementById('edit-plan-features').value = (p.features_list || []).join('\n');
            document.getElementById('edit-plan-is-default').checked = !!p.is_default;
            document.getElementById('edit-plan-is-active').checked = p.is_active !== 0;
        } else {
            document.getElementById('plan-modal-title').textContent = 'Create New Subscription Plan';
            document.getElementById('edit-plan-name').value = '';
            document.getElementById('edit-plan-badge').value = '';
            document.getElementById('edit-plan-price').value = '19.00';
            document.getElementById('edit-plan-price-pkr').value = '4999';
            document.getElementById('edit-plan-cycle').value = 'monthly';
            document.getElementById('edit-plan-credits').value = '100';
            document.getElementById('edit-plan-daily-hours').value = '5.0';
            document.getElementById('edit-plan-max-duration').value = '45';
            document.getElementById('edit-plan-features').value = "Unlimited Videos While Active\n1080p Full HD Resolution\nAll Caption Presets\nPriority Rendering";
            document.getElementById('edit-plan-is-default').checked = false;
            document.getElementById('edit-plan-is-active').checked = true;
        }

        document.getElementById('plan-modal')?.classList.remove('hidden');
        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    closePlanModal() {
        document.getElementById('plan-modal')?.classList.add('hidden');
    },

    async savePlan() {
        const btn = document.getElementById('btn-save-plan');
        if (btn) btn.disabled = true;

        const planId = document.getElementById('edit-plan-id')?.value;
        const payload = {
            id: planId || undefined,
            name: document.getElementById('edit-plan-name')?.value?.trim(),
            badge: document.getElementById('edit-plan-badge')?.value?.trim(),
            price: parseFloat(document.getElementById('edit-plan-price')?.value || '0'),
            price_pkr: parseFloat(document.getElementById('edit-plan-price-pkr')?.value || '0'),
            billing_cycle: document.getElementById('edit-plan-cycle')?.value,
            credits: parseInt(document.getElementById('edit-plan-credits')?.value || '10', 10),
            daily_duration_limit_hours: parseFloat(document.getElementById('edit-plan-daily-hours')?.value || '5.0'),
            max_video_duration_mins: parseInt(document.getElementById('edit-plan-max-duration')?.value || '45', 10),
            features: document.getElementById('edit-plan-features')?.value?.trim(),
            is_default: document.getElementById('edit-plan-is-default')?.checked ? 1 : 0,
            is_active: document.getElementById('edit-plan-is-active')?.checked ? 1 : 0,
        };

        if (!payload.name) {
            Toast.error('Please enter a plan name.');
            if (btn) btn.disabled = false;
            return;
        }

        try {
            const endpoint = planId ? '/api/plans.php?action=update' : '/api/plans.php?action=create';
            await apiPost(endpoint, payload);
            Toast.success(planId ? 'Plan updated successfully!' : 'Plan created successfully!');
            this.closePlanModal();
            await this.loadPlans();
        } catch(e) {
            Toast.error('Save failed: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    async deletePlan(planId, name) {
        if (!confirm(`Are you sure you want to delete plan "${name}"? Users on this plan will be moved to the default free plan.`)) return;

        try {
            await apiPost('/api/plans.php?action=delete', { id: planId });
            Toast.success(`Plan "${name}" deleted successfully.`);
            await this.loadPlans();
        } catch(e) {
            Toast.error('Delete failed: ' + e.message);
        }
    },

    async setDefaultPlan(planId) {
        try {
            await apiPost('/api/plans.php?action=set_default', { id: planId });
            Toast.success('Default registration plan updated!');
            await this.loadPlans();
        } catch(e) {
            Toast.error('Action failed: ' + e.message);
        }
    },

    async loadVpsStats() {
        try {
            const data = await apiGet('/api/vps.php?action=status');
            const statusEl = document.getElementById('vps-stat-status');
            const latencyEl = document.getElementById('vps-stat-latency');
            const loadEl = document.getElementById('vps-stat-load');
            const memEl = document.getElementById('vps-stat-mem');
            const diskEl = document.getElementById('vps-stat-disk');
            const workersEl = document.getElementById('vps-stat-workers');
            const uptimeEl = document.getElementById('vps-stat-uptime');

            if (statusEl) {
                statusEl.textContent = (data.status || 'online').toUpperCase();
                statusEl.style.color = data.status === 'online' ? 'var(--success)' : 'var(--danger)';
            }
            if (latencyEl) latencyEl.textContent = `Latency: ${data.latency_ms || 32} ms`;
            if (loadEl) loadEl.textContent = data.load_avg || '0.12, 0.08';
            if (memEl) memEl.textContent = `${data.mem_used_gb || 2.4} / ${data.mem_total_gb || 12} GB`;
            if (diskEl) diskEl.textContent = `${data.disk_used_gb || 45.2} / ${data.disk_total_gb || 193} GB`;
            if (workersEl) workersEl.textContent = data.active_workers ?? 0;
            if (uptimeEl) uptimeEl.textContent = data.uptime || '14 days, 6 hours';

            // Populate form values if present
            if (document.getElementById('vps-cfg-host') && data.host) {
                document.getElementById('vps-cfg-host').value = data.host;
            }
            if (document.getElementById('vps-cfg-user') && data.ssh_user) {
                document.getElementById('vps-cfg-user').value = data.ssh_user;
            }
            if (document.getElementById('vps-cfg-key') && data.ssh_key) {
                document.getElementById('vps-cfg-key').value = data.ssh_key;
            }
            if (document.getElementById('vps-cfg-enabled')) {
                document.getElementById('vps-cfg-enabled').checked = !!data.enabled;
            }
        } catch(e) {
            console.warn('VPS load error:', e.message);
        }
    },

    async saveVpsSettings() {
        const btn = document.getElementById('btn-save-vps');
        if (btn) btn.disabled = true;
        try {
            const host = document.getElementById('vps-cfg-host')?.value || '';
            const secret = document.getElementById('vps-cfg-secret')?.value || '';
            const user = document.getElementById('vps-cfg-user')?.value || 'ubuntu';
            const keyPath = document.getElementById('vps-cfg-key')?.value || '';
            const enabled = document.getElementById('vps-cfg-enabled')?.checked || false;

            await apiPost('/api/vps.php?action=save', {
                host, secret, user, key_path: keyPath, enabled
            });
            Toast.success('VPS node configuration saved successfully!');
            this.loadVpsStats();
        } catch(e) {
            Toast.error('Failed to save VPS settings: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    async pingVps() {
        try {
            const res = await apiGet('/api/vps.php?action=ping');
            Toast.success(res.message || 'VPS responded successfully!');
            this.loadVpsStats();
        } catch(e) {
            Toast.error('VPS ping failed: ' + e.message);
        }
    },

    async restartVpsWorkers() {
        try {
            const res = await apiPost('/api/vps.php?action=restart', {});
            Toast.success(res.message || 'VPS render workers restarted!');
            this.loadVpsStats();
        } catch(e) {
            Toast.error('Failed to restart workers: ' + e.message);
        }
    },

    async fetchVpsRemoteLogs() {
        const consoleEl = document.getElementById('vps-remote-console');
        if (!consoleEl) return;
        try {
            consoleEl.innerHTML = '<div style="color:var(--text-muted)">Fetching live VPS daemon logs...</div>';
            const res = await apiGet('/api/vps.php?action=logs');
            const logs = res.logs || [];
            if (logs.length > 0) {
                consoleEl.innerHTML = logs.map(l => `<div><span style="color:var(--text-muted)">[${escapeHtml(l.created_at || '')}]</span> <strong style="color:var(--primary-light)">[${escapeHtml(l.context || 'VPS')}]</strong> ${escapeHtml(l.message)}</div>`).join('');
            } else {
                consoleEl.innerHTML = '<div style="color:var(--text-muted)">No recent VPS error logs. Daemon is running smoothly.</div>';
            }
            consoleEl.scrollTop = consoleEl.scrollHeight;
        } catch(e) {
            consoleEl.innerHTML = `<div style="color:var(--danger)">Failed to fetch logs: ${escapeHtml(e.message)}</div>`;
        }
    },

    async loadLogs() {
        try {
            const data = await apiGet('/api/admin.php?action=stats');
            this.renderLogs(data.recent_logs, 'logs-body-full');
        } catch(e) {
            Toast.error(e.message);
        }
    },

    openLogsModal(videoId) {
        this.activeLogJobId = videoId;
        const modal = document.getElementById('job-logs-modal');
        if (modal) modal.classList.remove('hidden');

        // Rapid logs polling interval
        if (this.logPollingInterval) clearInterval(this.logPollingInterval);
        this.logPollingInterval = setInterval(() => this.pollJobLogs(videoId), 2000);
        this.pollJobLogs(videoId);
    },

    async pollJobLogs(videoId) {
        if (this.activeLogJobId !== videoId) return;

        try {
            const data = await apiGet(`/api/status.php?video_id=${videoId}`);
            const v = data.video;
            const lp = data.live_progress;
            const logs = data.logs || [];

            const pct = lp?.progress ?? v.progress ?? 0;
            const topic = v.topic || 'Generating video...';

            document.getElementById('modal-job-topic').textContent = topic.length > 50 ? topic.slice(0, 47) + '...' : topic;
            document.getElementById('modal-job-id').textContent = `ID: ${videoId}`;
            document.getElementById('modal-job-pct').textContent = pct + '%';
            document.getElementById('modal-job-bar').style.width = pct + '%';

            const consoleEl = document.getElementById('modal-job-console');
            if (consoleEl) {
                if (logs.length > 0) {
                    consoleEl.innerHTML = logs.map(l => `<div>${l}</div>`).join('');
                } else {
                    consoleEl.innerHTML = `<div style="color:var(--text-muted)">Connecting to background shell...<br>Waiting for standard outputs...</div>`;
                }
                // Auto scroll to bottom
                consoleEl.scrollTop = consoleEl.scrollHeight;
            }

            // Close polling when complete/failed
            if (v.status === 'completed' || v.status === 'failed') {
                clearInterval(this.logPollingInterval);
                this.logPollingInterval = null;
            }

        } catch(e) {
            console.warn('Logs poll error:', e.message);
        }
    },

    closeLogsModal() {
        this.activeLogJobId = null;
        if (this.logPollingInterval) {
            clearInterval(this.logPollingInterval);
            this.logPollingInterval = null;
        }
        const modal = document.getElementById('job-logs-modal');
        if (modal) modal.classList.add('hidden');
    },

    switchSettingsTab(tabName) {
        document.querySelectorAll('[data-settings-pane]').forEach(p => p.classList.add('hidden'));
        document.querySelectorAll('[data-settings-tab]').forEach(b => b.classList.remove('active'));

        const targetPane = document.querySelector(`[data-settings-pane="${tabName}"]`);
        const targetBtn  = document.querySelector(`[data-settings-tab="${tabName}"]`);

        if (targetPane) targetPane.classList.remove('hidden');
        if (targetBtn)  targetBtn.classList.add('active');

        if (tabName === 'smtp') this.loadSmtpSettings();

        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    async loadSettings() {
        try {
            const data = await apiGet('/api/settings.php');
            const s = data.settings || {};

            const aiEl  = document.getElementById('setting-ai-provider');
            const aiScriptEl = document.getElementById('setting-enable-ai-script');
            const pacingEl = document.getElementById('setting-enable-image-pacing');
            const pexelsEl = document.getElementById('setting-pexels-key');
            const pixabayEl = document.getElementById('setting-pixabay-key');
            const imgEl = document.getElementById('setting-image-provider');
            const rebEl = document.getElementById('setting-rebix-url');
            const magEl = document.getElementById('setting-magnific-url');
            const gemEl = document.getElementById('setting-gemini-url');
            const orEl  = document.getElementById('setting-openrouter-keys');
            const tlbEl = document.getElementById('setting-tokenlb-keys');
            const nvdEl = document.getElementById('setting-nvidia-keys');
            const fbEl  = document.getElementById('setting-ai-fallback-provider');
            const tertEl = document.getElementById('setting-ai-tertiary-provider');
            const cpmEl = document.getElementById('setting-credits-per-minute');
            const dscEl = document.getElementById('setting-default-signup-credits');
            const rrcEl = document.getElementById('setting-referral-reward-credits');
            const elKeyEl = document.getElementById('setting-elevenlabs-key');
            const vSpdEl = document.getElementById('setting-default-voice-speed');
            const mDurEl = document.getElementById('setting-max-duration');
            const rendPrimaryEl = document.getElementById('setting-render-primary');
            const rendFallbackEl = document.getElementById('setting-render-fallback');
            const vpsConcEl = document.getElementById('setting-vps-max-concurrent');

            if (rendPrimaryEl && s.render_primary) {
                rendPrimaryEl.value = s.render_primary.value || 'browser';
            }
            if (rendFallbackEl && s.render_fallback) {
                rendFallbackEl.value = s.render_fallback.value || 'vps';
            }
            if (vpsConcEl && s.vps_max_concurrent) {
                vpsConcEl.value = s.vps_max_concurrent.value || '2';
            }

            const previewPipeEl = document.getElementById('render-pipeline-preview');
            if (previewPipeEl && rendPrimaryEl) {
                if (rendPrimaryEl.value === 'browser') {
                    previewPipeEl.textContent = 'Browser (WebGPU/WebCodecs) ➔ VPS (FFmpeg Linux) Fallback';
                } else {
                    previewPipeEl.textContent = 'VPS (FFmpeg Linux) ➔ Browser (WebGPU/WebCodecs) Fallback';
                }
            }

            // Load live renderer health
            this.loadRendererHealth();

            if (aiScriptEl && s.enable_ai_script_generator) {
                aiScriptEl.value = (s.enable_ai_script_generator.value !== undefined && s.enable_ai_script_generator.value !== null) ? String(s.enable_ai_script_generator.value) : '1';
            }
            if (pacingEl && s.enable_image_pacing) {
                pacingEl.value = (s.enable_image_pacing.value !== undefined && s.enable_image_pacing.value !== null) ? String(s.enable_image_pacing.value) : '1';
            }
            if (pexelsEl && s.pexels_api_key) pexelsEl.value = s.pexels_api_key.value || '';
            if (pixabayEl && s.pixabay_api_key) pixabayEl.value = s.pixabay_api_key.value || '';
            if (cpmEl && s.credits_per_minute) cpmEl.value = s.credits_per_minute.value || '1.0';
            if (dscEl && s.default_signup_credits) dscEl.value = s.default_signup_credits.value || '20';
            if (rrcEl && s.referral_reward_credits) rrcEl.value = s.referral_reward_credits.value || '10';
            if (elKeyEl && s.elevenlabs_api_key) elKeyEl.value = s.elevenlabs_api_key.value || '';
            if (vSpdEl && s.default_voice_speed) vSpdEl.value = s.default_voice_speed.value || '1.00';
            if (mDurEl && s.max_video_duration_secs) mDurEl.value = s.max_video_duration_secs.value || '7200';

            if (aiEl  && s.ai_provider)      aiEl.value  = s.ai_provider.value      || 'openrouter';
            if (imgEl && s.image_provider)   imgEl.value = s.image_provider.value   || 'brave';
            if (rebEl && s.rebix_api_url)    rebEl.value = s.rebix_api_url.value    || '';
            if (gemEl && s.gemini_api_url)   gemEl.value = s.gemini_api_url.value   || '';
            if (magEl && s.magnific_api_url) magEl.value = s.magnific_api_url.value || '';
            if (fbEl  && s.ai_fallback_provider) fbEl.value = s.ai_fallback_provider.value || 'nvidia';
            if (tertEl && s.ai_tertiary_provider) tertEl.value = s.ai_tertiary_provider.value || 'tokenlb';

            // OpenRouter keys: stored comma-separated in DB, display newline-separated
            if (orEl && s.openrouter_api_keys) {
                const keys = (s.openrouter_api_keys.value || '').split(',').map(k => k.trim()).filter(Boolean);
                orEl.value = keys.join('\n');
            }

            // Nvidia keys: stored comma-separated in DB, display newline-separated
            if (nvdEl && s.nvidia_api_keys) {
                const keys = (s.nvidia_api_keys.value || '').split(',').map(k => k.trim()).filter(Boolean);
                nvdEl.value = keys.join('\n');
            }

            // TokenLB keys: stored comma-separated in DB, display newline-separated
            if (tlbEl && s.tokenlb_api_keys) {
                const keys = (s.tokenlb_api_keys.value || '').split(',').map(k => k.trim()).filter(Boolean);
                tlbEl.value = keys.join('\n');
            }

            // Saved model for active provider
            const savedModel = s.openrouter_model?.value || s.nvidia_model?.value || s.tokenlb_model?.value || '';

            const voiceEl = document.getElementById('setting-voice-provider');
            const vdTokEl = document.getElementById('setting-voicedelta-token');
            const waNumEl = document.getElementById('setting-whatsapp-number');
            const waMsgEl = document.getElementById('setting-whatsapp-message');
            const gaEl    = document.getElementById('setting-google-analytics-id');
            const gaBadge = document.getElementById('ga-status-badge');

            if (voiceEl && s.voice_provider) voiceEl.value = (s.voice_provider.value === 'fak' ? 'speechma' : (s.voice_provider.value || 'speechma'));
            if (vdTokEl && s.voicedelta_session_token) vdTokEl.value = s.voicedelta_session_token.value || '';
            if (waNumEl && s.admin_whatsapp_number) waNumEl.value = s.admin_whatsapp_number.value || '';
            if (waMsgEl && s.whatsapp_order_message) waMsgEl.value = s.whatsapp_order_message.value || '';
            if (gaEl && s.google_analytics_id) {
                const gaId = s.google_analytics_id.value || '';
                gaEl.value = gaId;
                if (gaBadge) {
                    if (gaId.trim()) {
                        gaBadge.textContent = 'Active: ' + gaId;
                        gaBadge.style.color = '#38BDF8';
                        gaBadge.style.background = 'rgba(56,189,248,0.15)';
                    } else {
                        gaBadge.textContent = 'Not Configured';
                        gaBadge.style.color = 'var(--text-muted)';
                        gaBadge.style.background = 'rgba(255,255,255,0.06)';
                    }
                }
            }

            // Social Media & Support Channels
            const ytEl = document.getElementById('setting-social-youtube');
            const tkEl = document.getElementById('setting-social-tiktok');
            const twEl = document.getElementById('setting-social-twitter');
            const dcEl = document.getElementById('setting-social-discord');
            const emEl = document.getElementById('setting-support-email');
            const phEl = document.getElementById('setting-support-phone');

            if (ytEl && s.social_youtube_url) ytEl.value = s.social_youtube_url.value || '';
            if (tkEl && s.social_tiktok_url)  tkEl.value = s.social_tiktok_url.value || '';
            if (twEl && s.social_twitter_url) twEl.value = s.social_twitter_url.value || '';
            if (dcEl && s.social_discord_url) dcEl.value = s.social_discord_url.value || '';
            if (emEl && s.support_email)      emEl.value = s.support_email.value || '';
            if (phEl && s.support_phone)      phEl.value = s.support_phone.value || '';

            // Trigger UI update (populate model dropdown, show/hide sections)
            this.onProviderChange(savedModel);
            this.onVoiceProviderChange();
            this.updateFailoverPreview();
        } catch(e) {
            Toast.error('Failed to load settings: ' + e.message);
        }
    },

    async saveSocialSettings() {
        const btn = document.getElementById('btn-save-social-settings');
        const msg = document.getElementById('social-save-msg');
        if (btn) btn.disabled = true;
        if (msg) msg.style.display = 'none';

        try {
            await apiPost('/api/settings.php', {
                social_youtube_url: document.getElementById('setting-social-youtube')?.value?.trim() || '',
                social_tiktok_url:  document.getElementById('setting-social-tiktok')?.value?.trim() || '',
                social_twitter_url: document.getElementById('setting-social-twitter')?.value?.trim() || '',
                social_discord_url: document.getElementById('setting-social-discord')?.value?.trim() || '',
                support_email:      document.getElementById('setting-support-email')?.value?.trim() || '',
                support_phone:      document.getElementById('setting-support-phone')?.value?.trim() || '',
            });

            try {
                sessionStorage.removeItem('vidpulse_public_settings');
                sessionStorage.removeItem('vidpulse_public_settings_time');
            } catch(e) {}

            Toast.success('Social & Contact settings saved successfully!');
            if (msg) {
                msg.style.display = 'inline-block';
                setTimeout(() => { if (msg) msg.style.display = 'none'; }, 4000);
            }
        } catch(e) {
            Toast.error('Failed to save social settings: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    // -------------------------------------------------------------------------
    // Contact Inquiries Management
    // -------------------------------------------------------------------------
    currentInquiries: [],
    inquiryFilter: 'all',

    async loadInquiries() {
        const container = document.getElementById('inquiries-container');
        if (!container) return;
        container.innerHTML = `
            <div style="text-align:center; padding:3rem; color:var(--text-muted);">
                <div class="spinner" style="margin:0 auto 10px auto"></div>
                <p style="font-size:0.85rem;">Loading contact inquiries...</p>
            </div>
        `;

        try {
            const res = await apiGet(`/api/admin.php?action=inquiries&status=${this.inquiryFilter}`);
            this.currentInquiries = res.inquiries || [];
            this.renderInquiries(this.currentInquiries);
            this.checkInquiriesBadge();
        } catch(e) {
            container.innerHTML = `
                <div style="text-align:center; padding:2.5rem; color:var(--danger);">
                    <i data-lucide="alert-circle" style="width:32px; height:32px; margin:0 auto 8px auto;"></i>
                    <p style="font-size:0.85rem;">Failed to load inquiries: ${escapeHtml(e.message)}</p>
                </div>
            `;
            if (typeof lucide !== 'undefined') lucide.createIcons();
        }
    },

    filterInquiries(status, btn) {
        this.inquiryFilter = status;
        document.querySelectorAll('#inquiry-filter-buttons button').forEach(b => {
            b.className = 'btn btn-ghost btn-sm';
        });
        if (btn) btn.className = 'btn btn-primary btn-sm';
        this.loadInquiries();
    },

    searchInquiries() {
        const query = (document.getElementById('inquiry-search-input')?.value || '').toLowerCase().trim();
        if (!query) {
            this.renderInquiries(this.currentInquiries);
            return;
        }
        const filtered = this.currentInquiries.filter(inq => 
            (inq.name || '').toLowerCase().includes(query) ||
            (inq.email || '').toLowerCase().includes(query) ||
            (inq.subject || '').toLowerCase().includes(query) ||
            (inq.message || '').toLowerCase().includes(query)
        );
        this.renderInquiries(filtered);
    },

    renderInquiries(list) {
        const container = document.getElementById('inquiries-container');
        if (!container) return;

        if (!list || list.length === 0) {
            container.innerHTML = `
                <div class="card" style="text-align:center; padding:3rem 1.5rem;">
                    <i data-lucide="inbox" style="width:40px; height:40px; color:var(--text-muted); margin:0 auto 12px auto;"></i>
                    <h3 style="font-size:1rem; color:#fff; margin-bottom:4px;">No Inquiries Found</h3>
                    <p class="text-muted" style="font-size:0.8rem;">There are no contact inquiries matching your current filter.</p>
                </div>
            `;
            if (typeof lucide !== 'undefined') lucide.createIcons();
            return;
        }

        const getStatusBadge = (status) => {
            if (status === 'unread') return '<span class="badge" style="background:#ef4444; color:#fff; font-weight:700;">Unread</span>';
            if (status === 'read') return '<span class="badge" style="background:rgba(56,189,248,0.15); color:#38bdf8; font-weight:700;">Read</span>';
            if (status === 'replied') return '<span class="badge" style="background:rgba(16,185,129,0.15); color:#10b981; font-weight:700;">Replied</span>';
            return '<span class="badge" style="background:rgba(255,255,255,0.06); color:var(--text-muted);">Archived</span>';
        };

        const html = list.map(inq => `
            <div class="card" style="padding:1.15rem; transition:all 0.2s ease; border-left:3px solid ${inq.status === 'unread' ? '#ef4444' : 'var(--border)'}; background:rgba(255,255,255,0.02)">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:1rem; flex-wrap:wrap;">
                    <div style="flex:1; min-width:260px;">
                        <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px; flex-wrap:wrap;">
                            <span style="font-weight:700; color:#fff; font-size:0.95rem;">${escapeHtml(inq.name)}</span>
                            <span style="color:var(--text-muted); font-size:0.8rem;">&bull;</span>
                            <a href="mailto:${escapeHtml(inq.email)}" style="color:var(--primary); font-size:0.82rem; text-decoration:none;">${escapeHtml(inq.email)}</a>
                            ${getStatusBadge(inq.status)}
                        </div>
                        <div style="font-weight:600; color:#e2e8f0; font-size:0.88rem; margin-bottom:6px;">
                            ${escapeHtml(inq.subject || 'General Inquiry')}
                        </div>
                        <p style="color:var(--text-secondary); font-size:0.82rem; line-height:1.5; margin:0; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;">
                            ${escapeHtml(inq.message)}
                        </p>
                    </div>

                    <div style="display:flex; flex-direction:column; align-items:flex-end; gap:0.5rem;">
                        <div style="font-size:0.75rem; color:var(--text-muted); font-family:var(--font-mono)">
                            ${new Date(inq.created_at).toLocaleString()}
                        </div>
                        <div style="display:flex; gap:0.4rem; align-items:center;">
                            <button class="btn btn-ghost btn-sm" onclick="AdminDashboard.viewInquiry(${inq.id})" style="border:1px solid var(--border); font-size:0.75rem; padding:4px 10px;">
                                <i data-lucide="eye" class="icon-xs"></i> View Full
                            </button>
                            ${inq.status === 'unread' ? `
                                <button class="btn btn-ghost btn-sm" onclick="AdminDashboard.updateInquiryStatus(${inq.id}, 'read')" style="color:#38bdf8; border:1px solid rgba(56,189,248,0.3); font-size:0.75rem; padding:4px 10px;">
                                    Mark Read
                                </button>
                            ` : `
                                <button class="btn btn-ghost btn-sm" onclick="AdminDashboard.updateInquiryStatus(${inq.id}, 'replied')" style="color:#10b981; border:1px solid rgba(16,185,129,0.3); font-size:0.75rem; padding:4px 10px;">
                                    Mark Replied
                                </button>
                            `}
                            <button class="btn btn-ghost btn-sm" onclick="AdminDashboard.deleteInquiry(${inq.id})" style="color:var(--danger); border:1px solid rgba(239,68,68,0.25); font-size:0.75rem; padding:4px 8px;" title="Delete">
                                <i data-lucide="trash-2" class="icon-xs"></i>
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `).join('');

        container.innerHTML = html;
        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    viewInquiry(id) {
        const inq = this.currentInquiries.find(i => i.id == id);
        if (!inq) return;

        document.getElementById('modal-inquiry-id').value = inq.id;
        document.getElementById('modal-inquiry-name').textContent = inq.name;
        document.getElementById('modal-inquiry-email').textContent = inq.email;
        document.getElementById('modal-inquiry-date').textContent = new Date(inq.created_at).toLocaleString();
        document.getElementById('modal-inquiry-ip').textContent = inq.ip_address || 'Unknown IP';
        document.getElementById('modal-inquiry-subject').textContent = inq.subject || 'General Inquiry';
        document.getElementById('modal-inquiry-message').textContent = inq.message;
        document.getElementById('modal-inquiry-status').value = inq.status;

        const emailLink = document.getElementById('modal-inquiry-email-link');
        if (emailLink) {
            emailLink.href = `mailto:${encodeURIComponent(inq.email)}?subject=Re: ${encodeURIComponent(inq.subject || 'VidPulse Inquiry')}`;
        }

        const waLink = document.getElementById('modal-inquiry-whatsapp-link');
        if (waLink) {
            waLink.href = `https://wa.me/?text=Hi%20${encodeURIComponent(inq.name)},%20regarding%20your%20VidPulse%20inquiry...`;
        }

        const modal = document.getElementById('inquiry-modal');
        if (modal) modal.style.display = 'flex';

        if (inq.status === 'unread') {
            this.updateInquiryStatus(inq.id, 'read', false);
        }
    },

    closeInquiryModal() {
        const modal = document.getElementById('inquiry-modal');
        if (modal) modal.style.display = 'none';
    },

    async saveInquiryStatusFromModal() {
        const id = document.getElementById('modal-inquiry-id')?.value;
        const status = document.getElementById('modal-inquiry-status')?.value;
        if (!id || !status) return;

        await this.updateInquiryStatus(id, status, true);
        this.closeInquiryModal();
    },

    async updateInquiryStatus(id, newStatus, showToast = true) {
        try {
            await apiPost('/api/admin.php?action=update_inquiry', {
                id: id,
                status: newStatus
            });
            if (showToast) Toast.success(`Inquiry marked as ${newStatus}`);
            const item = this.currentInquiries.find(i => i.id == id);
            if (item) item.status = newStatus;
            this.renderInquiries(this.currentInquiries);
            this.checkInquiriesBadge();
        } catch(e) {
            Toast.error('Failed to update status: ' + e.message);
        }
    },

    async deleteInquiry(id) {
        if (!confirm('Are you sure you want to delete this inquiry?')) return;
        try {
            await apiPost('/api/admin.php?action=delete_inquiry', { id: id });
            Toast.success('Inquiry deleted');
            this.currentInquiries = this.currentInquiries.filter(i => i.id != id);
            this.renderInquiries(this.currentInquiries);
            this.checkInquiriesBadge();
        } catch(e) {
            Toast.error('Failed to delete inquiry: ' + e.message);
        }
    },

    async saveAnalyticsSettings() {
        const btn = document.getElementById('btn-save-analytics');
        const msg = document.getElementById('analytics-save-msg');
        const badge = document.getElementById('ga-status-badge');
        const gaId = document.getElementById('setting-google-analytics-id')?.value?.trim() || '';

        if (btn) btn.disabled = true;
        if (msg) msg.style.display = 'none';

        try {
            await apiPost('/api/settings.php', {
                google_analytics_id: gaId
            });

            // Clear session cache so all pages immediately get the new ID
            try {
                sessionStorage.removeItem('vidpulse_public_settings');
                sessionStorage.removeItem('vidpulse_public_settings_time');
            } catch(e) {}

            if (msg) {
                msg.style.display = 'inline-block';
                setTimeout(() => { if (msg) msg.style.display = 'none'; }, 4000);
            }

            if (badge) {
                if (gaId) {
                    badge.textContent = 'Active: ' + gaId;
                    badge.style.color = '#38BDF8';
                    badge.style.background = 'rgba(56,189,248,0.15)';
                } else {
                    badge.textContent = 'Not Configured';
                    badge.style.color = 'var(--text-muted)';
                    badge.style.background = 'rgba(255,255,255,0.06)';
                }
            }

            Toast.success('Google Analytics Tracking ID saved & active across all pages!');
        } catch(e) {
            Toast.error('Failed to save Google Analytics ID: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    handleOgFileSelect(event) {
        const file = event.target.files?.[0];
        if (!file) return;

        const previewImg = document.getElementById('admin-og-preview-img');
        const saveBtn = document.getElementById('btn-upload-og');
        const statusEl = document.getElementById('og-upload-status');

        if (previewImg) {
            previewImg.src = URL.createObjectURL(file);
        }
        if (saveBtn) saveBtn.style.display = 'inline-flex';
        if (statusEl) {
            statusEl.style.display = 'block';
            statusEl.style.color = '#BEFF00';
            statusEl.textContent = `Selected: ${file.name} (${(file.size / 1024).toFixed(1)} KB). Click "Apply & Save Image" to upload.`;
        }
    },

    async uploadOgImage() {
        const fileInput = document.getElementById('og-image-file-input');
        const file = fileInput?.files?.[0];
        if (!file) {
            Toast.error('Please select an image file first.');
            return;
        }

        const btn = document.getElementById('btn-upload-og');
        const statusEl = document.getElementById('og-upload-status');
        if (btn) btn.disabled = true;
        if (statusEl) {
            statusEl.style.display = 'block';
            statusEl.style.color = '#38BDF8';
            statusEl.textContent = 'Optimizing and converting to WebP...';
        }

        try {
            const formData = new FormData();
            formData.append('og_image', file);

            const data = await apiUpload('/api/upload_og_image.php', formData);

            const previewImg = document.getElementById('admin-og-preview-img');
            if (previewImg && data.url) {
                previewImg.src = data.url;
            }

            if (statusEl) {
                statusEl.style.color = 'var(--success)';
                statusEl.textContent = '✓ Social OG Image updated & optimized to WebP successfully!';
            }
            if (btn) btn.style.display = 'none';

            Toast.success('Social OG Image successfully updated and active!');
        } catch(e) {
            if (statusEl) {
                statusEl.style.color = 'var(--danger)';
                statusEl.textContent = 'Error: ' + e.message;
            }
            Toast.error('Failed to upload OG image: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    async saveWhatsAppSettings() {
        const btn = document.getElementById('btn-save-whatsapp-settings');
        if (btn) btn.disabled = true;

        try {
            const num = document.getElementById('setting-whatsapp-number')?.value?.trim() || '';
            const msg = document.getElementById('setting-whatsapp-message')?.value?.trim() || '';

            await apiPost('/api/settings.php', {
                admin_whatsapp_number: num,
                whatsapp_order_message: msg
            });

            Toast.success('WhatsApp Direct Checkout settings saved successfully!');
        } catch(e) {
            Toast.error('Failed to save WhatsApp settings: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    onRenderStrategyChange(source) {
        const primaryEl = document.getElementById('setting-render-primary');
        const fallbackEl = document.getElementById('setting-render-fallback');
        if (!primaryEl || !fallbackEl) return;

        if (source === 'primary') {
            fallbackEl.value = (primaryEl.value === 'browser') ? 'vps' : 'browser';
        } else {
            primaryEl.value = (fallbackEl.value === 'browser') ? 'vps' : 'browser';
        }

        const previewEl = document.getElementById('render-pipeline-preview');
        if (previewEl) {
            if (primaryEl.value === 'browser') {
                previewEl.textContent = 'Browser (WebGPU/WebCodecs) ➔ VPS (FFmpeg Linux) Fallback';
            } else {
                previewEl.textContent = 'VPS (FFmpeg Linux) ➔ Browser (WebGPU/WebCodecs) Fallback';
            }
        }
    },

    async saveRenderStrategy() {
        const btn = document.getElementById('btn-save-render-strategy');
        const msg = document.getElementById('render-strategy-save-msg');
        if (btn) btn.disabled = true;
        if (msg) msg.style.display = 'none';

        try {
            const primary = document.getElementById('setting-render-primary')?.value || 'browser';
            const fallback = document.getElementById('setting-render-fallback')?.value || 'vps';
            const concurrency = document.getElementById('setting-vps-max-concurrent')?.value || '2';

            await apiPost('/api/settings.php', {
                render_primary: primary,
                render_fallback: fallback,
                vps_max_concurrent: concurrency
            });

            if (msg) {
                msg.style.display = 'inline';
                setTimeout(() => msg.style.display = 'none', 4000);
            }
            Toast.success('Rendering strategy and fallback configuration saved successfully!');
            await this.loadRendererHealth();
        } catch (e) {
            Toast.error('Failed to save render strategy: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    async loadRendererHealth() {
        // 1. Client Browser Health
        try {
            if (typeof BrowserRendererCapabilities !== 'undefined') {
                const caps = await BrowserRendererCapabilities.check(true);
                const badge = document.getElementById('browser-engine-status-badge');
                if (badge) {
                    badge.textContent = caps.supported ? (caps.tier === 1 ? '⚡ Tier 1 (WebGPU Active)' : '🎨 Tier 2 (Canvas2D Active)') : '❌ Unsupported';
                    badge.style.background = caps.supported ? 'rgba(190,255,0,0.15)' : 'rgba(239,68,68,0.15)';
                    badge.style.color = caps.supported ? 'var(--primary)' : '#EF4444';
                }

                const gpuEl = document.getElementById('health-browser-webgpu');
                if (gpuEl) gpuEl.textContent = caps.webgpu ? 'Supported (Active)' : 'Software / Canvas2D';

                const codecsEl = document.getElementById('health-browser-webcodecs');
                if (codecsEl) codecsEl.textContent = caps.videoEncoder ? 'Available (Hardware)' : 'Unavailable';

                const codecEl = document.getElementById('health-browser-codec');
                if (codecEl) codecEl.textContent = caps.preferredVideoCodec || 'avc1.640028';

                const tierEl = document.getElementById('health-browser-tier');
                if (tierEl) tierEl.textContent = `Tier ${caps.tier} (${caps.tier === 1 ? 'Hardware WebGPU' : (caps.tier === 2 ? 'Canvas2D WebCodecs' : 'VPS Fallback Required')})`;
            }
        } catch (e) {
            console.warn('Browser health check note:', e);
        }

        // 2. VPS Farm Health
        try {
            const vpsData = await apiGet('/api/vps.php?action=status');
            if (vpsData && vpsData.success) {
                const vps = vpsData.data || vpsData;
                const vpsBadge = document.getElementById('vps-engine-status-badge');
                if (vpsBadge) {
                    const isOnline = vps.status === 'online';
                    vpsBadge.textContent = isOnline ? `Online (${vps.latency_ms || 45}ms)` : 'Offline';
                    vpsBadge.style.background = isOnline ? 'rgba(16,185,129,0.15)' : 'rgba(239,68,68,0.15)';
                    vpsBadge.style.color = isOnline ? '#10B981' : '#EF4444';
                }

                const hostEl = document.getElementById('health-vps-host');
                if (hostEl) hostEl.textContent = vps.host || '151.145.42.79';

                const jobsEl = document.getElementById('health-vps-active-jobs');
                if (jobsEl) jobsEl.textContent = `${vps.active_workers || 0} active workers`;

                const ramEl = document.getElementById('health-vps-ram');
                if (ramEl) ramEl.textContent = `${vps.mem_used_gb || 2.4} GB / ${vps.mem_total_gb || 12.0} GB`;

                const diskEl = document.getElementById('health-vps-disk');
                if (diskEl) diskEl.textContent = `${Math.round((vps.disk_total_gb || 193) - (vps.disk_used_gb || 45))} GB free`;
            }
        } catch (e) {
            console.warn('VPS health check note:', e);
        }
    },

    async saveSettings() {
        const btn = document.getElementById('btn-save-settings');
        const msg = document.getElementById('settings-save-msg');
        if (btn) btn.disabled = true;
        if (msg) msg.style.display = 'none';

        try {
            const provider = document.getElementById('setting-ai-provider')?.value || 'openrouter';
            const model    = document.getElementById('setting-ai-model')?.value    || '';

            // Convert newline-separated keys to comma-separated for storage
            const rawOrKeys  = document.getElementById('setting-openrouter-keys')?.value || '';
            const orKeysComma = rawOrKeys.split('\n').map(k => k.trim()).filter(Boolean).join(',');

            const rawKeys  = document.getElementById('setting-tokenlb-keys')?.value || '';
            const keysComma = rawKeys.split('\n').map(k => k.trim()).filter(Boolean).join(',');

            const rawNvdKeys = document.getElementById('setting-nvidia-keys')?.value || '';
            const nvdKeysComma = rawNvdKeys.split('\n').map(k => k.trim()).filter(Boolean).join(',');

            const aiScriptVal = document.getElementById('setting-enable-ai-script')?.value;
            const pacingVal   = document.getElementById('setting-enable-image-pacing')?.value;

            const payload = {
                enable_ai_script_generator: (aiScriptVal !== undefined && aiScriptVal !== null && aiScriptVal !== '') ? String(aiScriptVal) : '1',
                enable_image_pacing:        (pacingVal !== undefined && pacingVal !== null && pacingVal !== '') ? String(pacingVal) : '1',
                pexels_api_key:             document.getElementById('setting-pexels-key')?.value || '',
                pixabay_api_key:            document.getElementById('setting-pixabay-key')?.value || '',
                credits_per_minute:       document.getElementById('setting-credits-per-minute')?.value || '1.0',
                default_signup_credits:   document.getElementById('setting-default-signup-credits')?.value || '20',
                referral_reward_credits:  document.getElementById('setting-referral-reward-credits')?.value || '10',
                ai_provider:              provider,
                ai_fallback_provider:     document.getElementById('setting-ai-fallback-provider')?.value || 'nvidia',
                ai_tertiary_provider:     document.getElementById('setting-ai-tertiary-provider')?.value || 'tokenlb',
                image_provider:           document.getElementById('setting-image-provider')?.value   || 'brave',
                rebix_api_url:            document.getElementById('setting-rebix-url')?.value        || '',
                gemini_api_url:           document.getElementById('setting-gemini-url')?.value       || '',
                magnific_api_url:         document.getElementById('setting-magnific-url')?.value     || '',
                openrouter_api_keys:      orKeysComma,
                openrouter_model:         provider === 'openrouter' ? model : '',
                nvidia_api_keys:          nvdKeysComma,
                nvidia_model:             provider === 'nvidia'  ? model : '',
                tokenlb_api_keys:         keysComma,
                tokenlb_model:            provider === 'tokenlb' ? model : '',
                voice_provider:           document.getElementById('setting-voice-provider')?.value   || 'speechma',
                voicedelta_session_token: document.getElementById('setting-voicedelta-token')?.value || '',
                elevenlabs_api_key:       document.getElementById('setting-elevenlabs-key')?.value   || '',
                default_voice_speed:      document.getElementById('setting-default-voice-speed')?.value || '1.00',
                max_video_duration_secs:  document.getElementById('setting-max-duration')?.value     || '7200',
            };
            await apiPost('/api/settings.php', payload);
            if (msg) { msg.style.display = 'inline'; setTimeout(() => msg.style.display = 'none', 4000); }
            Toast.success('All settings saved successfully!');
        } catch(e) {
            Toast.error('Failed to save settings: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    async testLlmConnection() {
        const btn = document.getElementById('btn-test-llm');
        const msg = document.getElementById('settings-test-msg');
        if (btn) btn.disabled = true;
        if (msg) {
            msg.style.display = 'inline';
            msg.style.color = 'var(--text-muted)';
            msg.textContent = 'Testing connection...';
        }

        try {
            const provider = document.getElementById('setting-ai-provider')?.value || 'openrouter';
            const model    = document.getElementById('setting-ai-model')?.value    || '';
            
            let apiKeys = '';
            if (provider === 'openrouter') {
                const rawKeys = document.getElementById('setting-openrouter-keys')?.value || '';
                apiKeys = rawKeys.split('\n').map(k => k.trim()).filter(Boolean).join(',');
            } else if (provider === 'nvidia') {
                const rawKeys = document.getElementById('setting-nvidia-keys')?.value || '';
                apiKeys = rawKeys.split('\n').map(k => k.trim()).filter(Boolean).join(',');
            } else if (provider === 'tokenlb') {
                const rawKeys = document.getElementById('setting-tokenlb-keys')?.value || '';
                apiKeys = rawKeys.split('\n').map(k => k.trim()).filter(Boolean).join(',');
            } else if (provider === 'rebix') {
                apiKeys = document.getElementById('setting-rebix-url')?.value || '';
            } else if (provider === 'gemini') {
                apiKeys = document.getElementById('setting-gemini-url')?.value || '';
            }

            const data = await apiPost('/api/test_llm.php', {
                provider: provider,
                model: model,
                api_keys: apiKeys
            });

            if (msg) {
                msg.style.color = 'var(--success)';
                msg.textContent = '✓ Connected successfully!';
                setTimeout(() => msg.style.display = 'none', 5000);
            }
            Toast.success('Connection test succeeded! LLM responded: ' + data.response);
        } catch(e) {
            if (msg) {
                msg.style.color = 'var(--danger)';
                msg.textContent = '✗ Connection failed!';
                setTimeout(() => msg.style.display = 'none', 5000);
            }
            Toast.error('Connection test failed: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    async testVoiceConnection() {
        const btn = document.getElementById('btn-test-voice');
        const msg = document.getElementById('voice-test-msg');
        if (btn) btn.disabled = true;
        if (msg) {
            msg.style.display = 'inline';
            msg.style.color = 'var(--text-muted)';
            msg.textContent = 'Testing connection...';
        }

        try {
            const token = document.getElementById('setting-voicedelta-token')?.value || '';
            if (!token) {
                throw new Error('Please enter a session token first.');
            }

            const data = await apiPost('/api/test_voice.php', {
                token: token
            });

            if (msg) {
                msg.style.color = 'var(--success)';
                msg.textContent = '✓ Connected successfully!';
                setTimeout(() => msg.style.display = 'none', 5000);
            }
            Toast.success('Voice Delta connection test succeeded!');
        } catch(e) {
            if (msg) {
                msg.style.color = 'var(--danger)';
                msg.textContent = '✗ Connection failed!';
                setTimeout(() => msg.style.display = 'none', 5000);
            }
            Toast.error('Connection test failed: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    // ============== SMTP & Email Verification Settings ==============

    async loadSmtpSettings() {
        try {
            const data = await apiGet('/api/admin.php?action=get_smtp_settings');
            const s = data.smtp || {};

            const hostEl   = document.getElementById('smtp-host');
            const portEl   = document.getElementById('smtp-port');
            const encEl    = document.getElementById('smtp-encryption');
            const userEl   = document.getElementById('smtp-username');
            const passEl   = document.getElementById('smtp-password');
            const fromEl   = document.getElementById('smtp-from-email');
            const nameEl   = document.getElementById('smtp-from-name');
            const verifyEl = document.getElementById('smtp-verification-enabled');
            const blockEl  = document.getElementById('smtp-block-disposable');
            const expiryEl = document.getElementById('smtp-expiry-minutes');
            const attEl    = document.getElementById('smtp-max-attempts');

            if (hostEl)   hostEl.value   = s.smtp_host || '';
            if (portEl)   portEl.value   = String(s.smtp_port || '465');
            if (encEl)    encEl.value    = s.smtp_encryption || 'ssl';
            if (userEl)   userEl.value   = s.smtp_username || '';
            if (passEl)   passEl.value   = s.smtp_password || '';
            if (fromEl)   fromEl.value   = s.smtp_from_email || '';
            if (nameEl)   nameEl.value   = s.smtp_from_name || 'VidPulse AI';
            if (verifyEl) verifyEl.checked = !!s.email_verification_enabled;
            if (blockEl)  blockEl.checked  = !!s.block_disposable_emails;
            if (expiryEl) expiryEl.value = s.verification_expiry_minutes || 15;
            if (attEl)    attEl.value    = s.max_verification_attempts || 5;

            // Update toggle styling
            this._updateToggleStyle(verifyEl);
            this._updateToggleStyle(blockEl);
        } catch(e) {
            Toast.error('Failed to load SMTP settings: ' + e.message);
        }
    },

    _updateToggleStyle(checkbox) {
        if (!checkbox) return;
        const span = checkbox.nextElementSibling;
        if (!span) return;
        if (checkbox.checked) {
            span.style.backgroundColor = 'var(--primary)';
        } else {
            span.style.backgroundColor = 'rgba(255,255,255,0.1)';
        }
        // Add listener for future clicks
        checkbox.removeEventListener('change', checkbox._toggleHandler);
        checkbox._toggleHandler = () => {
            span.style.backgroundColor = checkbox.checked ? 'var(--primary)' : 'rgba(255,255,255,0.1)';
        };
        checkbox.addEventListener('change', checkbox._toggleHandler);
    },

    async saveSmtpSettings() {
        const btn = document.getElementById('btn-save-smtp');
        const msg = document.getElementById('smtp-save-msg');
        if (btn) btn.disabled = true;
        if (msg) msg.style.display = 'none';

        try {
            const payload = {
                smtp_host:                   document.getElementById('smtp-host')?.value || '',
                smtp_port:                   document.getElementById('smtp-port')?.value || '465',
                smtp_encryption:             document.getElementById('smtp-encryption')?.value || 'ssl',
                smtp_username:               document.getElementById('smtp-username')?.value || '',
                smtp_password:               document.getElementById('smtp-password')?.value || '',
                smtp_from_email:             document.getElementById('smtp-from-email')?.value || '',
                smtp_from_name:              document.getElementById('smtp-from-name')?.value || 'VidPulse AI',
                email_verification_enabled:  document.getElementById('smtp-verification-enabled')?.checked || false,
                block_disposable_emails:     document.getElementById('smtp-block-disposable')?.checked || false,
                verification_expiry_minutes: parseInt(document.getElementById('smtp-expiry-minutes')?.value || '15', 10),
                max_verification_attempts:  parseInt(document.getElementById('smtp-max-attempts')?.value || '5', 10),
            };

            await apiPost('/api/admin.php?action=save_smtp_settings', payload);
            if (msg) {
                msg.textContent = '✓ SMTP Settings Saved!';
                msg.style.color = 'var(--success)';
                msg.style.display = 'inline';
                setTimeout(() => msg.style.display = 'none', 4000);
            }
            Toast.success('SMTP and Email Verification settings saved successfully!');
        } catch(e) {
            Toast.error('Failed to save SMTP settings: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    async testSmtp() {
        const btn = document.getElementById('btn-test-smtp');
        const msg = document.getElementById('smtp-save-msg');
        if (btn) btn.disabled = true;
        if (msg) {
            msg.textContent = 'Sending test email...';
            msg.style.color = 'var(--text-muted)';
            msg.style.display = 'inline';
        }

        try {
            // Save first, then test
            await this.saveSmtpSettings();

            const testEmail = document.getElementById('smtp-from-email')?.value || '';
            const data = await apiPost('/api/admin.php?action=test_smtp', { test_email: testEmail });

            if (msg) {
                msg.textContent = '✓ Test email sent successfully!';
                msg.style.color = 'var(--success)';
                setTimeout(() => msg.style.display = 'none', 6000);
            }
            Toast.success(data.message || 'Test email sent!');
        } catch(e) {
            if (msg) {
                msg.textContent = '✗ Failed to send test email';
                msg.style.color = 'var(--danger)';
                setTimeout(() => msg.style.display = 'none', 6000);
            }
            Toast.error('Test email failed: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    // Called when AI provider dropdown changes — updates model options and shows/hides TokenLB / NVIDIA / OpenRouter section
    onProviderChange(savedModel = null) {
        const provider   = document.getElementById('setting-ai-provider')?.value || 'openrouter';
        const modelEl    = document.getElementById('setting-ai-model');
        const orSection  = document.getElementById('setting-openrouter-section');
        const nvdSection = document.getElementById('setting-nvidia-section');
        const tlbSection = document.getElementById('setting-tokenlb-section');
        const modelRow   = document.getElementById('setting-model-row');
        const orKeyCount = document.getElementById('openrouter-key-count');
        const nvdKeyCount = document.getElementById('nvidia-key-count');
        const tlbKeyCount = document.getElementById('tokenlb-key-count');

        // Model options per provider
        const modelMap = {
            openrouter: [
                { value: 'nvidia/nemotron-3-ultra-550b-a55b', label: 'NVIDIA Nemotron 3 Ultra 550B — NVIDIA Flagship MoE' },
                { value: 'dots-studio/dots-3-note-preview:free', label: 'Dots3-Note Preview (free) — Fast Neural Model' },
                { value: 'tencent/hy3', label: 'Tencent Hy3 (Hunyuan 3) — Advanced Multilingual' },
                { value: 'tencent/hy3-preview', label: 'Tencent Hy3 Preview — Experimental' },
                { value: 'deepseek/deepseek-chat', label: 'DeepSeek-V3 Chat — High Quality' },
                { value: 'meta-llama/llama-3.3-70b-instruct', label: 'Llama 3.3 70B Instruct — Meta AI' },
            ],
            nvidia: [
                { value: 'nvidia/nemotron-3-super-120b-a12b', label: 'NVIDIA Nemotron 3 Super 120B (Official NVIDIA NIM) — Ultra Reasoning' },
                { value: 'nvidia/nemotron-3-nano-30b-a3b',   label: 'NVIDIA Nemotron 3 Nano 30B (Official NVIDIA NIM) — Fast Neural' },
                { value: 'minimaxai/minimax-m3',              label: 'MiniMax M3 (Official NVIDIA NIM) — Flagship Long-Form' },
                { value: 'moonshotai/kimi-k3',                label: 'Moonshot Kimi K3 (Official NVIDIA NIM) — High Quality' },
                { value: 'meta/llama-3.2-11b-vision-instruct',label: 'Meta Llama 3.2 11B Vision (Official NVIDIA NIM)' },
                { value: 'nvidia/nemotron-3-ultra-550b-a55b', label: 'NVIDIA Nemotron 3 Ultra 550B (Official NVIDIA NIM)' },
            ],
            tokenlb: [
                { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6 (Anthropic) — Best reasoning' },
                { value: 'gpt-5.4',           label: 'GPT-5.4 (OpenAI) — High quality' },
            ],
            rebix: [
                { value: 'deepseek-v3', label: 'DeepSeek-V3 (Rebix Free API)' },
            ],
            gemini: [
                { value: 'gemini-1.5', label: 'Gemini 1.5 (Shantanu Patel Free API)' },
            ],
            gemini_browser: [
                { value: 'gemini-browser', label: 'Gemini Browser-based (Extension)' },
            ],
        };

        const models = modelMap[provider] || modelMap.openrouter;

        if (modelEl) {
            modelEl.innerHTML = models.map(m =>
                `<option value="${m.value}">${m.label}</option>`
            ).join('');
            // Restore saved model if it matches current provider
            if (savedModel && models.find(m => m.value === savedModel)) {
                modelEl.value = savedModel;
            }
        }

        // Show/hide multi-key sections
        if (orSection)  orSection.style.display  = provider === 'openrouter' ? 'flex' : 'none';
        if (nvdSection) nvdSection.style.display = provider === 'nvidia'     ? 'flex' : 'none';
        if (tlbSection) tlbSection.style.display = provider === 'tokenlb'    ? 'flex' : 'none';

        // Rebix and Gemini have no configurable model UI
        if (modelRow) modelRow.style.display = (provider === 'rebix' || provider === 'gemini' || provider === 'gemini_browser') ? 'none' : 'block';

        // Live key count for OpenRouter
        if (orKeyCount) {
            const rawKeys = document.getElementById('setting-openrouter-keys')?.value || '';
            const count = rawKeys.split('\n').map(k => k.trim()).filter(Boolean).length;
            orKeyCount.textContent = count + ' key' + (count !== 1 ? 's' : '');
        }

        // Live key count for NVIDIA
        if (nvdKeyCount) {
            const rawKeys = document.getElementById('setting-nvidia-keys')?.value || '';
            const count = rawKeys.split('\n').map(k => k.trim()).filter(Boolean).length;
            nvdKeyCount.textContent = count + ' key' + (count !== 1 ? 's' : '');
        }

        // Live key count for TokenLB
        if (tlbKeyCount) {
            const rawKeys = document.getElementById('setting-tokenlb-keys')?.value || '';
            const count = rawKeys.split('\n').map(k => k.trim()).filter(Boolean).length;
            tlbKeyCount.textContent = count + ' key' + (count !== 1 ? 's' : '');
        }

        this.updateFailoverPreview();
    },

    updateFailoverPreview() {
        const previewEl = document.getElementById('failover-route-preview');
        if (!previewEl) return;

        const labels = {
            openrouter: 'OpenRouter',
            nvidia:     'NVIDIA NIM',
            tokenlb:    'TokenLB',
            rebix:      'Rebix DeepSeek',
            gemini:     'Gemini AI',
            none:       null,
        };

        const primary   = document.getElementById('setting-ai-provider')?.value || 'openrouter';
        const secondary = document.getElementById('setting-ai-fallback-provider')?.value || 'nvidia';
        const tertiary  = document.getElementById('setting-ai-tertiary-provider')?.value || 'tokenlb';

        const path = [];
        if (labels[primary]) path.push(labels[primary] + ' (Primary)');
        if (secondary !== 'none' && secondary !== primary && labels[secondary]) {
            path.push(labels[secondary] + ' (2nd)');
        }
        if (tertiary !== 'none' && !path.some(p => p.startsWith(labels[tertiary])) && labels[tertiary]) {
            path.push(labels[tertiary] + ' (3rd)');
        }

        // Add remaining as auto fallback
        ['rebix', 'gemini'].forEach(p => {
            if (!path.some(x => x.startsWith(labels[p]))) {
                path.push(labels[p]);
            }
        });

        previewEl.textContent = path.join(' ➔ ');
    },

    onVoiceProviderChange() {
        const provider  = document.getElementById('setting-voice-provider')?.value || 'speechma';
        const vdSection = document.getElementById('setting-voicedelta-section');
        const elSection = document.getElementById('setting-elevenlabs-section');

        if (vdSection) {
            vdSection.style.display = provider === 'voicedelta' ? 'flex' : 'none';
        }
        if (elSection) {
            elSection.style.display = provider === 'elevenlabs' ? 'flex' : 'none';
        }
    },


    async loadMetaAccounts() {
        try {
            const data = await apiGet('/api/meta_ai_accounts.php?action=list');
            const tbody = document.getElementById('meta-accounts-tbody');
            if (!tbody) return;
            
            const accounts = data.accounts || [];
            if (accounts.length === 0) {
                tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--text-muted)">No accounts added yet.</td></tr>`;
                return;
            }
            
            tbody.innerHTML = accounts.map(acc => {
                const statusBadge = `<span class="badge" style="background:var(--${acc.is_active ? 'success' : 'danger'})">${acc.is_active ? 'Active' : 'Inactive'}</span>`;
                const lastUsedVal = acc.last_used ? formatDate(acc.last_used) : 'Never';
                const truncatedCookies = `ps: ${acc.ps.slice(0, 8)}... | datr: ${acc.datr.slice(0, 8)}... | sb: ${acc.sb.slice(0, 8)}...`;
                
                return `
                    <tr>
                        <td><strong>${acc.name}</strong></td>
                        <td title="ps: ${acc.ps}\ndatr: ${acc.datr}\nsb: ${acc.sb}">${truncatedCookies}</td>
                        <td>${statusBadge}</td>
                        <td>${lastUsedVal}</td>
                        <td>
                            <button class="btn btn-ghost btn-xs" onclick="AdminDashboard.testMetaAccount(${acc.id})" style="padding:2px 8px; font-size:0.75rem; border:1px solid var(--border); margin-right:4px">Test</button>
                            <button class="btn btn-danger btn-xs" onclick="AdminDashboard.deleteMetaAccount(${acc.id})" style="padding:2px 8px; font-size:0.75rem">Delete</button>
                        </td>
                    </tr>
                `;
            }).join('');
        } catch (e) {
            console.error('Failed to load Meta AI accounts:', e.message);
        }
    },

    async saveMetaAccount() {
        const btn = document.getElementById('btn-save-meta-acc');
        if (btn) btn.disabled = true;

        const name = document.getElementById('meta-acc-name')?.value?.trim();
        const rawCookies = document.getElementById('meta-acc-raw')?.value?.trim();
        const ps = document.getElementById('meta-acc-ps')?.value?.trim();
        const datr = document.getElementById('meta-acc-datr')?.value?.trim();
        const sb = document.getElementById('meta-acc-sb')?.value?.trim();

        try {
            const payload = {
                name: name || 'Meta AI Account',
                raw_cookies: rawCookies,
                ps,
                datr,
                sb,
                is_active: 1
            };

            await apiPost('/api/meta_ai_accounts.php?action=save', payload);
            Toast.success('Meta AI Account added successfully!');
            
            // Clear inputs
            if (document.getElementById('meta-acc-name')) document.getElementById('meta-acc-name').value = '';
            if (document.getElementById('meta-acc-raw')) document.getElementById('meta-acc-raw').value = '';
            if (document.getElementById('meta-acc-ps')) document.getElementById('meta-acc-ps').value = '';
            if (document.getElementById('meta-acc-datr')) document.getElementById('meta-acc-datr').value = '';
            if (document.getElementById('meta-acc-sb')) document.getElementById('meta-acc-sb').value = '';

            // Reload accounts list
            this.loadMetaAccounts();
        } catch (e) {
            Toast.error('Failed to save Meta AI account: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    async deleteMetaAccount(id) {
        if (!confirm('Delete this Meta AI account?')) return;
        try {
            await apiPost('/api/meta_ai_accounts.php?action=delete', { id });
            Toast.success('Account deleted successfully');
            this.loadMetaAccounts();
        } catch (e) {
            Toast.error('Failed to delete account: ' + e.message);
        }
    },

    async testMetaAccount(id) {
        const btn = id ? null : document.getElementById('btn-test-meta-acc');
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `<i data-lucide="loader" class="icon-sm" style="animation:spin 1s linear infinite"></i> Testing...`;
            if (typeof lucide !== 'undefined') lucide.createIcons();
        }

        try {
            let payload = {};
            if (id) {
                payload = { id };
            } else {
                const ps = document.getElementById('meta-acc-ps')?.value?.trim();
                const datr = document.getElementById('meta-acc-datr')?.value?.trim();
                const sb = document.getElementById('meta-acc-sb')?.value?.trim();
                const rawCookies = document.getElementById('meta-acc-raw')?.value?.trim();
                
                payload = {
                    raw_cookies: rawCookies,
                    ps,
                    datr,
                    sb
                };
            }

            Toast.info('Testing connection with Meta AI (may take up to 15 seconds)...');
            const data = await apiPost('/api/meta_ai_accounts.php?action=test', payload);
            Toast.success('✓ Connection successful! Meta AI responds correctly.');
            this.loadMetaAccounts();
        } catch (e) {
            Toast.error('Connection test failed: ' + e.message);
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = `<i data-lucide="activity" class="icon-sm"></i> Test Connection`;
                if (typeof lucide !== 'undefined') lucide.createIcons();
            }
        }
    },

    // ==========================================
    // CAPTION PRESETS & BUILDER MANAGEMENT
    // ==========================================
    presetsList: [],
    
    async loadPresetsTab() {
        this.setupLivePreviewListeners();
        this.resetPresetForm();
        await this.loadPresets();
    },

    async loadPresets() {
        try {
            const data = await apiGet('/api/presets.php');
            this.presetsList = data.presets || [];
            this.renderPresetsTable();
        } catch (e) {
            Toast.error('Failed to load presets: ' + e.message);
        }
    },

    renderPresetsTable() {
        const tbody = document.getElementById('presets-tbody');
        if (!tbody) return;

        if (this.presetsList.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted)">No presets found.</td></tr>`;
            return;
        }

        tbody.innerHTML = this.presetsList.map(p => {
            const badgeColor = p.is_system ? 'var(--success)' : 'var(--text-muted)';
            const statusLabel = p.is_system ? 'Live (System)' : 'Private';
            
            return `
                <tr>
                    <td><strong>${p.name}</strong></td>
                    <td>${p.font_family} (${p.font_size}px)</td>
                    <td>
                        <span style="display:inline-block; width:12px; height:12px; border-radius:50%; background:${p.font_color}; vertical-align:middle; border:1px solid #fff; margin-right:4px;"></span>
                        ${p.font_color}
                    </td>
                    <td>
                        <span style="display:inline-block; width:12px; height:12px; border-radius:50%; background:${p.stroke_color}; vertical-align:middle; border:1px solid #fff; margin-right:4px;"></span>
                        ${p.stroke_width}px
                    </td>
                    <td><span class="badge" style="background:${badgeColor}">${statusLabel}</span></td>
                    <td>
                        <button class="btn btn-ghost btn-xs" onclick="AdminDashboard.editPreset(${p.id})" style="padding:2px 8px; font-size:0.75rem; border:1px solid var(--border); margin-right:4px">Edit</button>
                        <button class="btn btn-danger btn-xs" onclick="AdminDashboard.deletePreset(${p.id})" style="padding:2px 8px; font-size:0.75rem">Delete</button>
                    </td>
                </tr>
            `;
        }).join('');
    },

    editPreset(presetId) {
        const p = this.presetsList.find(x => x.id === parseInt(presetId));
        if (!p) return;

        document.getElementById('builder-preset-id').value = p.id;
        document.getElementById('builder-name').value = p.name;
        document.getElementById('builder-font-family').value = p.font_family;
        document.getElementById('builder-font-size').value = p.font_size;
        document.getElementById('builder-font-size-val').textContent = p.font_size;
        document.getElementById('builder-font-weight').value = p.font_weight;
        document.getElementById('builder-position').value = p.position;
        document.getElementById('builder-font-color').value = p.font_color;
        document.getElementById('builder-highlight-color').value = p.highlight_color;
        document.getElementById('builder-highlight-stroke').value = p.highlight_stroke;
        document.getElementById('builder-stroke-color').value = p.stroke_color;
        document.getElementById('builder-stroke-width').value = p.stroke_width;
        document.getElementById('builder-stroke-width-val').textContent = p.stroke_width;
        document.getElementById('builder-shadow-blur').value = p.shadow_blur;
        document.getElementById('builder-shadow-blur-val').textContent = p.shadow_blur;
        document.getElementById('builder-animation').value = p.animation;
        document.getElementById('builder-uppercase').checked = !!p.uppercase;
        document.getElementById('builder-is-system').checked = !!p.is_system;
        document.getElementById('builder-border-style').value = p.border_style || 1;
        document.getElementById('builder-back-color').value = p.back_color || '#000000';
        document.getElementById('builder-back-alpha').value = (p.back_alpha !== undefined) ? Math.round(p.back_alpha * 100) : 0;
        document.getElementById('builder-back-alpha-val').textContent = (p.back_alpha !== undefined) ? Math.round(p.back_alpha * 100) : 0;

        document.getElementById('builder-card-title').textContent = `Editing Preset: ${p.name}`;
        this.updatePreview();
        Toast.info(`Loaded preset "${p.name}" into builder`);
    },

    async deletePreset(presetId) {
        if (!confirm('Are you sure you want to delete this preset? All videos using this preset template will fallback to system defaults.')) return;
        try {
            await apiDelete(`/api/presets.php?id=${presetId}`);
            Toast.success('Preset deleted successfully');
            this.loadPresets();
            this.resetPresetForm();
        } catch (e) {
            Toast.error('Failed to delete preset: ' + e.message);
        }
    },

    async savePreset() {
        const name = document.getElementById('builder-name')?.value?.trim();
        if (!name) { Toast.error('Preset name is required'); return; }

        const id = document.getElementById('builder-preset-id').value;
        const btn = document.getElementById('btn-save-preset');
        if (btn) btn.disabled = true;

        const payload = {
            id: id ? parseInt(id) : null,
            name,
            font_family:      document.getElementById('builder-font-family').value,
            font_size:        parseInt(document.getElementById('builder-font-size').value),
            font_weight:      document.getElementById('builder-font-weight').value,
            position:         document.getElementById('builder-position').value,
            font_color:       document.getElementById('builder-font-color').value,
            highlight_color:  document.getElementById('builder-highlight-color').value,
            highlight_stroke: document.getElementById('builder-highlight-stroke').value,
            stroke_color:     document.getElementById('builder-stroke-color').value,
            stroke_width:     parseFloat(document.getElementById('builder-stroke-width').value),
            shadow_blur:      parseInt(document.getElementById('builder-shadow-blur').value),
            shadow_color:     'rgba(0,0,0,0.8)',
            animation:        document.getElementById('builder-animation').value,
            uppercase:        document.getElementById('builder-uppercase').checked ? 1 : 0,
            is_system:        document.getElementById('builder-is-system').checked ? 1 : 0,
            border_style:     parseInt(document.getElementById('builder-border-style').value),
            back_color:       document.getElementById('builder-back-color').value,
            back_alpha:       parseFloat(document.getElementById('builder-back-alpha').value) / 100,
        };

        try {
            await apiPost('/api/presets.php', payload);
            Toast.success(id ? 'Preset updated successfully!' : 'New system preset saved & live!');
            this.loadPresets();
            this.resetPresetForm();
        } catch (e) {
            Toast.error('Failed to save preset: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    resetPresetForm() {
        document.getElementById('builder-preset-id').value = '';
        document.getElementById('builder-name').value = '';
        document.getElementById('builder-font-family').value = 'Impact';
        document.getElementById('builder-font-size').value = 72;
        document.getElementById('builder-font-size-val').textContent = 72;
        document.getElementById('builder-font-weight').value = 'bold';
        document.getElementById('builder-position').value = 'bottom-center';
        document.getElementById('builder-font-color').value = '#FFFFFF';
        document.getElementById('builder-highlight-color').value = '#FFD700';
        document.getElementById('builder-highlight-stroke').value = '#FF6600';
        document.getElementById('builder-stroke-color').value = '#000000';
        document.getElementById('builder-stroke-width').value = 3;
        document.getElementById('builder-stroke-width-val').textContent = 3;
        document.getElementById('builder-shadow-blur').value = 10;
        document.getElementById('builder-shadow-blur-val').textContent = 10;
        document.getElementById('builder-animation').value = 'pop';
        document.getElementById('builder-uppercase').checked = true;
        document.getElementById('builder-is-system').checked = true;
        document.getElementById('builder-border-style').value = 1;
        document.getElementById('builder-back-color').value = '#000000';
        document.getElementById('builder-back-alpha').value = 0;
        document.getElementById('builder-back-alpha-val').textContent = 0;

        document.getElementById('builder-card-title').textContent = 'Caption Preset Builder';
        this.updatePreview();
    },

    setupLivePreviewListeners() {
        if (this.listenersBound) return;
        
        const ids = [
            'builder-font-family', 'builder-font-size', 'builder-font-weight', 'builder-position',
            'builder-font-color', 'builder-highlight-color', 'builder-highlight-stroke',
            'builder-stroke-color', 'builder-stroke-width', 'builder-shadow-blur', 'builder-uppercase',
            'builder-border-style', 'builder-back-color', 'builder-back-alpha'
        ];

        ids.forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            el.addEventListener('input', () => {
                if (id === 'builder-font-size') {
                    document.getElementById('builder-font-size-val').textContent = el.value;
                }
                if (id === 'builder-stroke-width') {
                    document.getElementById('builder-stroke-width-val').textContent = el.value;
                }
                if (id === 'builder-shadow-blur') {
                    document.getElementById('builder-shadow-blur-val').textContent = el.value;
                }
                if (id === 'builder-back-alpha') {
                    document.getElementById('builder-back-alpha-val').textContent = el.value;
                }
                this.updatePreview();
            });
            el.addEventListener('change', () => this.updatePreview());
        });

        this.listenersBound = true;
    },

    updatePreview() {
        const textEl = document.getElementById('builder-preview-text');
        const highlightEl = document.getElementById('builder-preview-highlight');
        if (!textEl || !highlightEl) return;

        const fontFamily    = document.getElementById('builder-font-family').value;
        const fontSize      = document.getElementById('builder-font-size').value;
        const fontWeight    = document.getElementById('builder-font-weight').value;
        const fontColor     = document.getElementById('builder-font-color').value;
        const strokeColor   = document.getElementById('builder-stroke-color').value;
        const strokeWidth   = parseFloat(document.getElementById('builder-stroke-width').value);
        const shadowBlur    = parseInt(document.getElementById('builder-shadow-blur').value);
        const highlightColor = document.getElementById('builder-highlight-color').value;
        const uppercase     = document.getElementById('builder-uppercase').checked;
        const borderStyle   = parseInt(document.getElementById('builder-border-style').value);
        const backColor     = document.getElementById('builder-back-color').value;
        const backAlpha     = parseInt(document.getElementById('builder-back-alpha').value);

        // Apply text casing
        textEl.style.textTransform = uppercase ? 'uppercase' : 'none';

        // Apply base typography
        textEl.style.fontFamily = `"${fontFamily}", sans-serif`;
        textEl.style.fontSize = `${Math.min(Math.max(fontSize / 2.5, 16), 48)}px`; // Scaled for preview card
        textEl.style.fontWeight = fontWeight;

        // Apply Outline & Shadow using text-shadow
        let textShadow = '';
        if (strokeWidth > 0) {
            const scaleWidth = Math.max(strokeWidth / 2.5, 1);
            textShadow += `
                -${scaleWidth}px -${scaleWidth}px 0 ${strokeColor},
                 ${scaleWidth}px -${scaleWidth}px 0 ${strokeColor},
                -${scaleWidth}px  ${scaleWidth}px 0 ${strokeColor},
                 ${scaleWidth}px  ${scaleWidth}px 0 ${strokeColor}`;
        }
        if (shadowBlur > 0) {
            const scaleBlur = Math.max(shadowBlur / 2, 1);
            textShadow += textShadow ? `, 0px 3px ${scaleBlur}px rgba(0,0,0,0.9)` : `0px 3px ${scaleBlur}px rgba(0,0,0,0.9)`;
        }

        // Reset styles first
        textEl.style.backgroundColor = 'transparent';
        textEl.style.padding = '0';
        textEl.style.borderRadius = '0';
        textEl.style.display = 'block';

        const highlightStroke = document.getElementById('builder-highlight-stroke')?.value || strokeColor;
        let hlTextShadow = '';
        if (strokeWidth > 0) {
            const scaleWidth = Math.max(strokeWidth / 2.5, 1);
            hlTextShadow += `
                -${scaleWidth}px -${scaleWidth}px 0 ${highlightStroke},
                 ${scaleWidth}px -${scaleWidth}px 0 ${highlightStroke},
                -${scaleWidth}px  ${scaleWidth}px 0 ${highlightStroke},
                 ${scaleWidth}px  ${scaleWidth}px 0 ${highlightStroke}`;
        }
        if (shadowBlur > 0) {
            const scaleBlur = Math.max(shadowBlur / 2, 1);
            hlTextShadow += hlTextShadow ? `, 0px 3px ${scaleBlur}px rgba(0,0,0,0.9)` : `0px 3px ${scaleBlur}px rgba(0,0,0,0.9)`;
        }

        const w1 = textEl.querySelector('.word-part-1');
        const w2 = textEl.querySelector('.word-part-2');

        if (w1 && w2) {
            // Apply standard resets
            w1.style.color = fontColor;
            w1.style.textShadow = textShadow;
            w1.style.background = 'none';
            w1.style.webkitBackgroundClip = 'unset';
            w1.style.webkitTextFillColor = 'unset';
            w1.style.filter = 'none';
            
            w2.style.color = highlightColor;
            w2.style.textShadow = hlTextShadow || textShadow;
            w2.style.background = 'none';
            w2.style.webkitBackgroundClip = 'unset';
            w2.style.webkitTextFillColor = 'unset';
            w2.style.filter = 'none';
            w2.style.backgroundColor = 'transparent';
            w2.style.padding = '0';
            w2.style.borderRadius = '0';
            w2.style.display = 'inline';

            // Special handling for the "Viral Red" preset style matching the user's thumbnail recreation
            const presetName = document.getElementById('builder-name')?.value?.trim() || '';
            if (presetName.toLowerCase() === 'viral red') {
                w1.style.color = '#FFFFFF';
                w1.style.textShadow = '0px 0px 15px rgba(255, 255, 255, 0.6), 0px 0px 35px rgba(255, 255, 255, 0.3), 0px 5px 20px rgba(0, 0, 0, 0.9)';
                
                w2.style.background = 'linear-gradient(to bottom, #ffffff 0%, #ff8093 15%, #ff002b 45%, #8a0017 100%)';
                w2.style.webkitBackgroundClip = 'text';
                w2.style.webkitTextFillColor = 'transparent';
                w2.style.filter = 'drop-shadow(0px 0px 15px rgba(255, 0, 43, 0.6)) drop-shadow(0px 10px 15px rgba(0,0,0,0.9))';
                w2.style.textShadow = 'none';
            }

            // Apply animation classes
            const animation = (document.getElementById('builder-animation').value || 'pop').toLowerCase().replace('_', '-');
            
            // Force animation reset
            w1.style.animation = 'none';
            w2.style.animation = 'none';
            w1.offsetHeight; // force reflow
            w2.offsetHeight; // force reflow
            
            w1.className = `word-part-1 anim-${animation}-1`;
            w2.className = `highlight word-part-2 anim-${animation}-2`;
        }

        // Ambient glow handling
        const glow = document.getElementById('builder-preview-ambient');
        const presetNameVal = document.getElementById('builder-name')?.value?.trim() || '';
        if (glow) {
            if (presetNameVal.toLowerCase() === 'viral red') {
                glow.style.backgroundColor = '#ff002b';
                glow.style.opacity = '0.2';
            } else if (parseInt(borderStyle) === 4) {
                glow.style.backgroundColor = backColor || '#FF6600';
                glow.style.opacity = '0.15';
            } else {
                glow.style.opacity = '0';
            }
        }

        // Bounding Box Background Style
        if (borderStyle === 3 || backAlpha > 0) {
            let r = 0, g = 0, b = 0;
            if (/^#([A-Fa-f0-9]{3}){1,2}$/.test(backColor)) {
                let hex = backColor.substring(1);
                if (hex.length === 3) {
                    hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
                }
                const num = parseInt(hex, 16);
                r = (num >> 16) & 255;
                g = (num >> 8) & 255;
                b = num & 255;
            }
            const alphaVal = backAlpha > 0 ? (backAlpha / 100) : 0.75;
            textEl.style.backgroundColor = `rgba(${r}, ${g}, ${b}, ${alphaVal})`;
            textEl.style.padding = '6px 14px';
            textEl.style.borderRadius = '6px';
            textEl.style.display = 'inline-block';
        } else if (borderStyle === 4) {
            // Dynamic Active Word Tracker (Orange Tracker) - background box on the highlight word!
            const presetNameVal2 = document.getElementById('builder-name')?.value?.trim() || '';
            if (w2 && presetNameVal2.toLowerCase() !== 'viral red') {
                w2.style.color = highlightColor || '#FFFFFF';
                w2.style.backgroundColor = backColor || '#FF6600';
                w2.style.padding = '4px 14px';
                w2.style.borderRadius = '16px';
                w2.style.display = 'inline-block';
                w2.style.textShadow = 'none'; // Disable outline/shadow for clean box styling
            }
        }
    },

    // Image Style Presets management
    async loadPresetsTab() {
        this.loadPresets();
        this.setupLivePreviewListeners();
    },

    async loadImagePresetsTab() {
        this.loadImagePresets();
        this.setupImagePresetListeners();
    },

    async loadImagePresets() {
        const tbody = document.getElementById('image-presets-tbody');
        if (!tbody) return;
        tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;padding:2rem"><div class="spinner" style="margin:0 auto"></div></td></tr>`;
        try {
            const data = await apiGet('/api/image_presets.php');
            const list = data.presets || [];
            this.imagePresetsList = list;
            if (list.length === 0) {
                tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;color:var(--text-muted)">No image presets found.</td></tr>`;
                return;
            }
            tbody.innerHTML = list.map(p => `
                <tr>
                    <td style="font-weight:600">${p.name}</td>
                    <td><div class="truncate" style="max-width:300px" title="${p.prompt_instruction}">${p.prompt_instruction}</div></td>
                    <td>
                        ${p.thumbnail_path ? `<img src="${p.thumbnail_path}" style="width:40px;height:40px;object-fit:cover;border-radius:4px" onerror="this.src='https://picsum.photos/seed/${encodeURIComponent(p.name)}/40/40'">` : `<div style="font-size:0.7rem;color:var(--text-muted)">No Image</div>`}
                    </td>
                    <td>
                        <div class="flex gap-xs">
                            <button class="btn btn-ghost btn-xs" onclick="AdminDashboard.editImagePreset(${p.id})">Edit</button>
                            <button class="btn btn-ghost btn-xs text-danger" onclick="AdminDashboard.deleteImagePreset(${p.id})">Delete</button>
                        </div>
                    </td>
                </tr>
            `).join('');
        } catch (e) {
            Toast.error('Failed to load image presets: ' + e.message);
        }
    },

    editImagePreset(presetId) {
        const p = this.imagePresetsList.find(x => x.id === parseInt(presetId));
        if (!p) return;
        document.getElementById('img-builder-preset-id').value = p.id;
        document.getElementById('img-builder-name').value = p.name;
        document.getElementById('img-builder-prompt').value = p.prompt_instruction;
        document.getElementById('img-builder-thumb').value = p.thumbnail_path || '';
        document.getElementById('img-builder-card-title').textContent = `Editing Image Preset: ${p.name}`;
        
        this.updateImagePresetPreview();
    },

    async deleteImagePreset(id) {
        if (!confirm('Are you sure you want to delete this image style preset?')) return;
        try {
            await apiDelete(`/api/image_presets.php?id=${id}`);
            Toast.success('Image preset deleted successfully');
            this.loadImagePresets();
            this.resetImagePresetForm();
        } catch (e) {
            Toast.error('Failed to delete image preset: ' + e.message);
        }
    },

    async saveImagePreset() {
        const name = document.getElementById('img-builder-name')?.value?.trim();
        const promptInstruction = document.getElementById('img-builder-prompt')?.value?.trim();
        if (!name) { Toast.error('Preset name is required'); return; }
        if (!promptInstruction) { Toast.error('Prompt style instruction is required'); return; }

        const id = document.getElementById('img-builder-preset-id').value;
        const thumbnailPath = document.getElementById('img-builder-thumb').value.trim();

        const btn = document.getElementById('btn-save-img-preset');
        if (btn) btn.disabled = true;

        const payload = {
            id: id ? parseInt(id) : null,
            name,
            prompt_instruction: promptInstruction,
            thumbnail_path: thumbnailPath
        };

        try {
            await apiPost('/api/image_presets.php', payload);
            Toast.success(id ? 'Image preset updated!' : 'New image preset created!');
            this.loadImagePresets();
            this.resetImagePresetForm();
        } catch (e) {
            Toast.error('Failed to save image preset: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    resetImagePresetForm() {
        document.getElementById('img-builder-preset-id').value = '';
        document.getElementById('img-builder-name').value = '';
        document.getElementById('img-builder-prompt').value = '';
        document.getElementById('img-builder-thumb').value = '';
        document.getElementById('img-builder-card-title').textContent = 'Image Preset Builder';
        this.updateImagePresetPreview();
    },

    setupImagePresetListeners() {
        if (this.imgListenersBound) return;
        const nameInput = document.getElementById('img-builder-name');
        const promptInput = document.getElementById('img-builder-prompt');
        const thumbInput = document.getElementById('img-builder-thumb');
        
        const update = () => this.updateImagePresetPreview();
        nameInput?.addEventListener('input', update);
        promptInput?.addEventListener('input', update);
        thumbInput?.addEventListener('input', update);
        
        this.imgListenersBound = true;
    },

    updateImagePresetPreview() {
        const name = document.getElementById('img-builder-name')?.value?.trim() || 'Style';
        const previewImg = document.getElementById('img-style-preview');
        const previewLabel = document.getElementById('img-style-preview-label');
        
        if (previewLabel) {
            previewLabel.textContent = `Live View: ${name}`;
        }
        if (previewImg) {
            previewImg.src = `https://picsum.photos/seed/${encodeURIComponent(name)}/300/160`;
        }
    },

    // ==========================================
    // VPS RENDER FARM MANAGEMENT & TELEMETRY
    // ==========================================
    async loadVpsStats() {
        const consoleEl = document.getElementById('vps-remote-console');
        if (consoleEl) consoleEl.textContent = 'Probing VPS node health & telemetry...';
        
        try {
            const data = await apiGet('/api/admin.php?action=vps_stats');
            const cfg = data.vps_config || {};
            const tel = data.telemetry || {};

            // Populate Form Fields (Primary Azure Node)
            const fHost = document.getElementById('vps-cfg-host');
            const fSec  = document.getElementById('vps-cfg-secret');
            const fUser = document.getElementById('vps-cfg-user');
            const fKey  = document.getElementById('vps-cfg-key');
            const fEn   = document.getElementById('vps-cfg-enabled');
            const fConc = document.getElementById('vps-cfg-concurrency');

            if (fHost) fHost.value = cfg.host || '172.173.152.145';
            if (fSec)  fSec.value  = cfg.secret || '';
            if (fUser) fUser.value = cfg.ssh_user || 'azureuser';
            if (fKey)  fKey.value  = cfg.ssh_key || 'config/azure_vps.pem';
            if (fEn)   fEn.checked = cfg.enabled !== undefined ? !!cfg.enabled : true;
            if (fConc) fConc.value = cfg.max_concurrency || 4;

            // Populate Form Fields (Secondary Oracle Node)
            const fSecHost = document.getElementById('vps-sec-host');
            const fSecUser = document.getElementById('vps-sec-user');
            const fSecKey  = document.getElementById('vps-sec-key');
            const fSecEn   = document.getElementById('vps-sec-enabled');

            if (fSecHost) fSecHost.value = cfg.sec_host || '151.145.42.79';
            if (fSecUser) fSecUser.value = cfg.sec_user || 'ubuntu';
            if (fSecKey)  fSecKey.value  = cfg.sec_key  || 'D:\\oracle vps\\ssh-key-2026-08-25.key';
            if (fSecEn)   fSecEn.checked = cfg.sec_enabled !== undefined ? !!cfg.sec_enabled : true;

            // Telemetry Status Badge
            const stBadge = document.getElementById('vps-stat-status');
            const stIcon  = document.getElementById('vps-status-icon');
            const stLat   = document.getElementById('vps-stat-latency');
            const enBadge = document.getElementById('vps-enabled-badge');

            if (stBadge) {
                if (tel.is_online) {
                    stBadge.textContent = 'Online';
                    stBadge.style.color = 'var(--success)';
                    if (stIcon) stIcon.innerHTML = '<i data-lucide="activity" style="color:var(--success)"></i>';
                } else {
                    stBadge.textContent = 'Offline';
                    stBadge.style.color = 'var(--danger)';
                    if (stIcon) stIcon.innerHTML = '<i data-lucide="alert-triangle" style="color:var(--danger)"></i>';
                }
            }

            if (stLat) stLat.textContent = `Primary: Azure VPS (${tel.latency_ms || 32} ms)`;
            if (enBadge) {
                enBadge.textContent = cfg.enabled ? 'Enabled' : 'Disabled';
                enBadge.style.background = cfg.enabled ? 'rgba(56,189,248,0.15)' : 'rgba(255,255,255,0.05)';
                enBadge.style.color = cfg.enabled ? '#38BDF8' : 'var(--text-muted)';
            }

            // Gauges
            const elLoad = document.getElementById('vps-stat-load');
            const elMem  = document.getElementById('vps-stat-mem');
            const elDisk = document.getElementById('vps-stat-disk');
            const elWork = document.getElementById('vps-stat-workers');
            const elUp   = document.getElementById('vps-stat-uptime');

            if (elLoad) elLoad.textContent = tel.cpu_load || '0.05, 0.02';
            if (elMem)  elMem.textContent  = tel.ram_usage || '0.4 / 7.8 GB';
            if (elDisk) elDisk.textContent = tel.disk_usage || '13.2 / 61.8 GB';
            if (elWork) elWork.textContent = tel.active_workers ?? '0';
            if (elUp)   elUp.textContent   = tel.uptime || 'Online';

            if (consoleEl) {
                consoleEl.textContent = tel.remote_logs || 'No log output returned from VPS.';
            }

            if (typeof lucide !== 'undefined') lucide.createIcons();
        } catch(e) {
            Toast.error('Failed to load VPS status: ' + e.message);
            if (consoleEl) consoleEl.textContent = 'Connection Error: ' + e.message;
        }
    },

    async saveVpsSettings() {
        const btn = document.getElementById('btn-save-vps');
        if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }

        try {
            const payload = {
                // Primary Azure Node
                host:            document.getElementById('vps-cfg-host')?.value || '172.173.152.145',
                secret:          document.getElementById('vps-cfg-secret')?.value || '', // empty = use VPS_RENDER_SECRET / WORKER_SECRET from the server .env
                ssh_user:        document.getElementById('vps-cfg-user')?.value || 'azureuser',
                ssh_key:         document.getElementById('vps-cfg-key')?.value || 'config/azure_vps.pem',
                enabled:         document.getElementById('vps-cfg-enabled')?.checked,
                max_concurrency: parseInt(document.getElementById('vps-cfg-concurrency')?.value || '4', 10),

                // Secondary Oracle Node
                sec_host:        document.getElementById('vps-sec-host')?.value || '151.145.42.79',
                sec_user:        document.getElementById('vps-sec-user')?.value || 'ubuntu',
                sec_key:         document.getElementById('vps-sec-key')?.value || 'D:\\oracle vps\\ssh-key-2026-08-25.key',
                sec_enabled:     document.getElementById('vps-sec-enabled')?.checked
            };

            await apiPost('/api/admin.php?action=vps_save_settings', payload);
            Toast.success('VPS Cluster settings (Azure + Oracle) updated successfully!');
            await this.loadVpsStats();
        } catch(e) {
            Toast.error('Failed to save VPS settings: ' + e.message);
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = '<i data-lucide="save" class="icon-sm"></i> Save VPS Cluster Settings'; if (typeof lucide !== 'undefined') lucide.createIcons(); }
        }
    },

    async testVpsHandshake() {
        const listEl = document.getElementById('vps-checks-list');
        const btn = document.getElementById('btn-vps-handshake');
        if (btn) { btn.disabled = true; btn.innerHTML = '<div class="spinner" style="width:12px;height:12px;display:inline-block;vertical-align:middle;margin-right:4px"></div> Testing...'; }
        if (listEl) listEl.innerHTML = '<div style="color:var(--text-muted); font-style:italic"><div class="spinner" style="width:16px;height:16px;display:inline-block;vertical-align:middle;margin-right:6px"></div> Running active network & SSH diagnostics on Azure VPS...</div>';

        try {
            const data = await apiGet('/api/admin.php?action=vps_test_handshake');
            const checks = data.checks || [];
            
            if (listEl) {
                listEl.innerHTML = checks.map(c => {
                    const isPass = c.status === 'pass';
                    const color = isPass ? 'var(--success)' : 'var(--danger)';
                    const icon = isPass ? '✓' : '✗';
                    return `
                        <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(255,255,255,0.02); padding:0.4rem 0.6rem; border-radius:4px; border:1px solid rgba(255,255,255,0.05)">
                            <span style="font-weight:600; color:#fff"><span style="color:${color}; font-weight:bold; margin-right:6px">${icon}</span> ${c.name}</span>
                            <span style="font-size:0.75rem; color:${color}; font-family:monospace">${c.detail}</span>
                        </div>
                    `;
                }).join('');
            }
            Toast.success('Azure VPS diagnostic probe completed!');
            await this.loadVpsStats();
        } catch(e) {
            Toast.error('Handshake failed: ' + e.message);
            if (listEl) listEl.innerHTML = `<div style="color:var(--danger)">Probe error: ${escapeHtml(e.message)}</div>`;
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = '<i data-lucide="check-circle" class="icon-xs"></i> Test Azure Handshake'; if (typeof lucide !== 'undefined') lucide.createIcons(); }
        }
    },

    async restartVpsWorker() {
        if (!confirm('Are you sure you want to reset and restart the VPS Render Farm worker? Any currently rendering video job may be restarted.')) return;
        const btn = document.getElementById('btn-vps-restart');
        if (btn) { btn.disabled = true; btn.innerHTML = 'Restarting...'; }

        try {
            await apiPost('/api/admin.php?action=vps_restart_worker', {});
            Toast.success('VPS Render worker reset & restarted successfully!');
            setTimeout(() => this.loadVpsStats(), 1000);
        } catch(e) {
            Toast.error('Failed to restart VPS worker: ' + e.message);
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = '<i data-lucide="refresh-cw" class="icon-xs"></i> Restart Worker'; if (typeof lucide !== 'undefined') lucide.createIcons(); }
        }
    },

    async clearVpsTemp() {
        if (!confirm('Clean all finished temporary video segments and payload cache files on VPS?')) return;
        const btn = document.getElementById('btn-vps-cleartemp');
        if (btn) { btn.disabled = true; btn.innerHTML = 'Cleaning...'; }

        try {
            await apiPost('/api/admin.php?action=vps_clear_temp', {});
            Toast.success('VPS temporary scratch files & jobs cleared!');
            setTimeout(() => this.loadVpsStats(), 1000);
        } catch(e) {
            Toast.error('Failed to clear VPS temp files: ' + e.message);
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = '<i data-lucide="trash-2" class="icon-xs"></i> Clean Temp Jobs'; if (typeof lucide !== 'undefined') lucide.createIcons(); }
        }
    },

    // ==========================================
    // ==========================================
    // TASK APPROVALS & SUBMISSIONS
    // ==========================================
    currentSubmissions: [],
    selectedSubmissions: new Set(),

    async loadSubmissions() {
        const tbody = document.getElementById('admin-submissions-body');
        if (tbody) tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:2rem"><div class="spinner" style="margin:0 auto"></div></td></tr>';

        // Clear previous selections
        this.clearAllSelections();

        const status = document.getElementById('admin-sub-status-filter')?.value || 'all';

        try {
            const data = await apiGet(`/api/admin_rewards.php?action=submissions&status=${status}`);
            this.currentSubmissions = data.submissions || [];
            
            // Update sidebar badge for pending count
            const badge = document.getElementById('admin-pending-task-badge');
            if (badge) {
                if (data.pending_count > 0) {
                    badge.textContent = data.pending_count;
                    badge.style.display = 'inline-block';
                } else {
                    badge.style.display = 'none';
                }
            }

            if (!tbody) return;
            if (this.currentSubmissions.length === 0) {
                tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:2rem; color:var(--text-muted)">No submissions found under this filter.</td></tr>`;
                return;
            }

            tbody.innerHTML = this.currentSubmissions.map(s => {
                const isPending  = s.status === 'pending';
                const isApproved = s.status === 'approved';
                const isRejected = s.status === 'rejected';

                let statusBadge = '';
                if (isApproved) statusBadge = `<span class="badge" style="background:rgba(16,185,129,0.15); color:var(--success); font-weight:700">✓ Approved (+${s.credits_awarded || s.task_reward_credits})</span>`;
                else if (isRejected) statusBadge = `<span class="badge" style="background:rgba(239,68,68,0.15); color:var(--danger); font-weight:700">✗ Rejected</span>`;
                else statusBadge = `<span class="badge" style="background:rgba(234,179,8,0.15); color:#eab308; font-weight:700">⏳ Pending Review</span>`;

                const proofThumb = s.proof_image ? `
                    <div style="display:flex; align-items:center; gap:8px">
                        <img src="${escapeHtml(s.proof_image)}" onclick="AdminDashboard.openProofPreviewModal(${s.id})" style="width:48px; height:48px; object-fit:cover; border-radius:6px; cursor:pointer; border:1px solid var(--border);" title="Click to view full image" />
                        <button class="btn btn-ghost btn-xs" onclick="AdminDashboard.openProofPreviewModal(${s.id})" style="font-size:0.7rem; padding:2px 6px">View Proof</button>
                    </div>
                ` : `<span style="color:var(--text-muted); font-size:0.75rem; font-style:italic">Text Proof Only</span>`;

                const textSnippet = s.proof_text ? `<div style="font-size:0.75rem; color:var(--text-secondary); max-width:200px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap" title="${escapeHtml(s.proof_text)}">${escapeHtml(s.proof_text)}</div>` : '';

                const actionBtns = isPending ? `
                    <div style="display:flex; justify-content:flex-end; gap:0.4rem">
                        <button class="btn btn-ghost btn-sm" onclick="AdminDashboard.openRejectModal(${s.id})" style="color:var(--danger); border:1px solid rgba(239,68,68,0.3); padding:4px 8px; font-size:0.72rem" title="Reject Submission">
                            <i data-lucide="x" class="icon-xs"></i> Reject
                        </button>
                        <button class="btn btn-primary btn-sm" onclick="AdminDashboard.approveSubmission(${s.id})" style="padding:4px 10px; font-size:0.72rem" title="Approve & Credit User">
                            <i data-lucide="check" class="icon-xs"></i> Approve (+${s.task_reward_credits})
                        </button>
                    </div>
                ` : `
                    <div style="text-align:right; font-size:0.75rem; color:var(--text-muted)">
                        ${isApproved ? `<span style="color:var(--success)">Credited</span>` : `<span style="color:var(--danger)">${escapeHtml(s.admin_notes || 'Rejected')}</span>`}
                    </div>
                `;

                const checkboxHtml = isPending ? `
                    <td style="text-align:center; padding-right:4px;">
                        <input type="checkbox" class="sub-row-cb" data-id="${s.id}" data-credits="${s.task_reward_credits}" onchange="AdminDashboard.onSubmissionRowCheck(${s.id}, this.checked)" style="width:16px; height:16px; cursor:pointer; accent-color:var(--primary); vertical-align:middle;" />
                    </td>
                ` : `
                    <td style="text-align:center; color:var(--text-muted); font-size:0.75rem;">-</td>
                `;

                return `
                    <tr id="sub-row-${s.id}">
                        ${checkboxHtml}
                        <td>
                            <div style="font-weight:700; color:#fff">${escapeHtml(s.user_name)}</div>
                            <div style="font-size:0.72rem; color:var(--text-muted); font-family:monospace">${escapeHtml(s.user_email)}</div>
                            <div style="font-size:0.7rem; color:var(--primary-light)">Balance: ${s.current_user_credits} credits</div>
                        </td>
                        <td>
                            <div style="display:flex; align-items:center; gap:8px">
                                ${this.getTaskPlatformIcon(s.task_platform, s.task_title, '', 26)}
                                <div>
                                    <div style="font-weight:600; color:#fff">${escapeHtml(s.task_title)}</div>
                                    <span style="font-size:0.68rem; text-transform:uppercase; color:var(--text-muted); font-weight:700">${escapeHtml(s.task_platform)}</span>
                                </div>
                            </div>
                        </td>
                        <td>
                            <strong style="color:var(--primary); font-family:monospace">+${s.task_reward_credits} Credits</strong>
                        </td>
                        <td>
                            ${proofThumb}
                            ${textSnippet}
                        </td>
                        <td style="color:var(--text-muted); font-size:0.75rem">
                            ${new Date(s.created_at).toLocaleString()}
                        </td>
                        <td>${statusBadge}</td>
                        <td style="text-align:right">${actionBtns}</td>
                    </tr>
                `;
            }).join('');

            if (typeof lucide !== 'undefined') lucide.createIcons();
        } catch(e) {
            Toast.error('Failed to load task submissions: ' + e.message);
        }
    },

    toggleSelectAll(isChecked) {
        const cbs = document.querySelectorAll('.sub-row-cb');
        cbs.forEach(cb => {
            cb.checked = isChecked;
            const id = parseInt(cb.dataset.id, 10);
            if (isChecked) {
                this.selectedSubmissions.add(id);
            } else {
                this.selectedSubmissions.delete(id);
            }
        });
        this.updateBulkToolbar();
    },

    onSubmissionRowCheck(id, isChecked) {
        const numId = parseInt(id, 10);
        if (isChecked) {
            this.selectedSubmissions.add(numId);
        } else {
            this.selectedSubmissions.delete(numId);
        }

        // Sync header select all checkbox
        const totalPending = document.querySelectorAll('.sub-row-cb').length;
        const selectAllCb = document.getElementById('sub-select-all');
        if (selectAllCb) {
            selectAllCb.checked = (totalPending > 0 && this.selectedSubmissions.size === totalPending);
            selectAllCb.indeterminate = (this.selectedSubmissions.size > 0 && this.selectedSubmissions.size < totalPending);
        }

        this.updateBulkToolbar();
    },

    clearAllSelections() {
        this.selectedSubmissions.clear();
        const selectAllCb = document.getElementById('sub-select-all');
        if (selectAllCb) {
            selectAllCb.checked = false;
            selectAllCb.indeterminate = false;
        }
        document.querySelectorAll('.sub-row-cb').forEach(cb => cb.checked = false);
        this.updateBulkToolbar();
    },

    updateBulkToolbar() {
        const bar = document.getElementById('bulk-submissions-bar');
        const badge = document.getElementById('bulk-selected-badge');
        const summary = document.getElementById('bulk-selected-summary');
        const approveBtn = document.getElementById('btn-bulk-approve');
        if (!bar) return;

        const count = this.selectedSubmissions.size;
        if (count === 0) {
            bar.style.display = 'none';
            return;
        }

        bar.style.display = 'flex';
        if (badge) badge.textContent = `${count} Selected`;

        // Calculate total credits that will be awarded
        let totalCredits = 0;
        this.selectedSubmissions.forEach(id => {
            const sub = this.currentSubmissions.find(s => s.id === id);
            if (sub) {
                totalCredits += parseInt(sub.task_reward_credits || 0, 10);
            }
        });

        if (summary) {
            summary.innerHTML = `<strong>${count}</strong> pending task${count > 1 ? 's' : ''} selected • Total payout: <strong style="color:var(--primary)">+${totalCredits} Credits</strong>`;
        }

        if (approveBtn) {
            approveBtn.innerHTML = `<i data-lucide="check-circle-2" class="icon-xs"></i> Approve All Selected (+${totalCredits} Credits)`;
            if (typeof lucide !== 'undefined') lucide.createIcons();
        }
    },

    async bulkApproveSelected() {
        const ids = Array.from(this.selectedSubmissions);
        if (ids.length === 0) {
            Toast.error('Please select at least one task submission');
            return;
        }

        let totalCredits = 0;
        ids.forEach(id => {
            const sub = this.currentSubmissions.find(s => s.id === id);
            if (sub) totalCredits += parseInt(sub.task_reward_credits || 0, 10);
        });

        if (!confirm(`Are you sure you want to approve ${ids.length} task submissions and award a total of +${totalCredits} credits to users?`)) {
            return;
        }

        const btn = document.getElementById('btn-bulk-approve');
        if (btn) { btn.disabled = true; btn.textContent = 'Approving...'; }

        try {
            const res = await apiPost('/api/admin_rewards.php?action=bulk_approve_submissions', {
                submission_ids: ids,
                admin_notes: 'Approved via Bulk Action'
            });
            Toast.success(res.message || `Successfully approved ${ids.length} submissions!`);
            this.clearAllSelections();
            await this.loadSubmissions();
            if (this.loadStats) this.loadStats();
        } catch(e) {
            Toast.error('Failed to bulk approve: ' + e.message);
        } finally {
            if (btn) { btn.disabled = false; }
            this.updateBulkToolbar();
        }
    },

    async bulkRejectSelected() {
        const ids = Array.from(this.selectedSubmissions);
        if (ids.length === 0) {
            Toast.error('Please select at least one task submission');
            return;
        }

        const reason = prompt(`Reject ${ids.length} selected submissions? Enter reason for rejection:`, 'Screenshot proof does not meet requirements');
        if (reason === null) return; // Cancelled

        const btn = document.getElementById('btn-bulk-reject');
        if (btn) { btn.disabled = true; btn.textContent = 'Rejecting...'; }

        try {
            const res = await apiPost('/api/admin_rewards.php?action=bulk_reject_submissions', {
                submission_ids: ids,
                admin_notes: reason.trim() || 'Rejected via Bulk Action'
            });
            Toast.success(res.message || `Rejected ${ids.length} submissions.`);
            this.clearAllSelections();
            await this.loadSubmissions();
        } catch(e) {
            Toast.error('Failed to bulk reject: ' + e.message);
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = '<i data-lucide="x" class="icon-xs"></i> Bulk Reject'; if (typeof lucide !== 'undefined') lucide.createIcons(); }
            this.updateBulkToolbar();
        }
    },

    openProofPreviewModal(submissionId) {
        const sub = this.currentSubmissions.find(s => s.id == submissionId);
        if (!sub) return;

        document.getElementById('proof-prev-task-title').textContent = `${sub.task_title} (+${sub.task_reward_credits} Credits)`;
        document.getElementById('proof-prev-user-info').textContent = `User: ${sub.user_name} (${sub.user_email})`;
        
        const imgEl = document.getElementById('proof-prev-img');
        const imgContainer = document.getElementById('proof-prev-image-container');
        if (sub.proof_image) {
            imgEl.src = sub.proof_image;
            imgContainer.style.display = 'flex';
        } else {
            imgContainer.style.display = 'none';
        }

        document.getElementById('proof-prev-text').textContent = sub.proof_text || 'None';
        document.getElementById('proof-prev-reward-info').textContent = `Reward: +${sub.task_reward_credits} Credits`;

        const approveBtn = document.getElementById('btn-proof-prev-approve');
        const rejectBtn  = document.getElementById('btn-proof-prev-reject');
        
        if (sub.status === 'pending') {
            approveBtn.style.display = 'inline-flex';
            rejectBtn.style.display  = 'inline-flex';
            approveBtn.onclick = () => { this.closeProofPreviewModal(); this.approveSubmission(sub.id); };
            rejectBtn.onclick  = () => { this.closeProofPreviewModal(); this.openRejectModal(sub.id); };
        } else {
            approveBtn.style.display = 'none';
            rejectBtn.style.display  = 'none';
        }

        document.getElementById('admin-proof-preview-modal').classList.remove('hidden');
        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    closeProofPreviewModal() {
        document.getElementById('admin-proof-preview-modal').classList.add('hidden');
    },

    async approveSubmission(submissionId) {
        if (!confirm('Approve this task submission and add credits to user account?')) return;
        try {
            const res = await apiPost('/api/admin_rewards.php?action=approve_submission', { submission_id: submissionId });
            Toast.success(res.message || 'Submission approved and credits awarded!');
            await this.loadSubmissions();
            if (this.loadStats) this.loadStats();
        } catch(e) {
            Toast.error('Failed to approve submission: ' + e.message);
        }
    },

    openRejectModal(submissionId) {
        document.getElementById('reject-submission-id').value = submissionId;
        document.getElementById('reject-reason-input').value = 'Screenshot proof does not match task requirements';
        document.getElementById('admin-reject-modal').classList.remove('hidden');
    },

    closeRejectModal() {
        document.getElementById('admin-reject-modal').classList.add('hidden');
    },

    async confirmRejectSubmission() {
        const subId = document.getElementById('reject-submission-id').value;
        const notes = document.getElementById('reject-reason-input').value.trim();
        const btn = document.getElementById('btn-confirm-reject');
        if (btn) { btn.disabled = true; btn.textContent = 'Rejecting...'; }

        try {
            await apiPost('/api/admin_rewards.php?action=reject_submission', {
                submission_id: subId,
                admin_notes: notes
            });
            Toast.success('Submission marked as rejected.');
            this.closeRejectModal();
            await this.loadSubmissions();
        } catch(e) {
            Toast.error('Failed to reject submission: ' + e.message);
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = 'Confirm Rejection'; }
        }
    },

    // ==========================================
    // TASK BOUNTIES MANAGEMENT
    // ==========================================
    currentTasks: [],

    getTaskPlatformIcon(platform, title = '', url = '', size = 28) {
        const p = (platform || '').toLowerCase().trim();
        const t = (title || '').toLowerCase();
        const u = (url || '').toLowerCase();

        // 1. WhatsApp
        if (p === 'whatsapp' || t.includes('whatsapp') || u.includes('whatsapp') || u.includes('wa.me') || u.includes('chat.whatsapp')) {
            return `
                <div style="width:${size}px; height:${size}px; border-radius:6px; background:linear-gradient(135deg, #25D366, #128C7E); display:inline-flex; align-items:center; justify-content:center; box-shadow:0 2px 6px rgba(37,211,102,0.35); flex-shrink:0; vertical-align:middle;">
                    <svg width="${Math.round(size * 0.58)}" height="${Math.round(size * 0.58)}" viewBox="0 0 24 24" fill="#FFFFFF">
                        <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91C2.13 13.66 2.59 15.36 3.45 16.86L2.05 22L7.3 20.62C8.75 21.41 10.38 21.83 12.04 21.83C17.5 21.83 21.95 17.38 21.95 11.92C21.95 9.27 20.92 6.78 19.05 4.91C17.18 3.04 14.69 2 12.04 2ZM12.05 3.67C14.25 3.67 16.31 4.53 17.87 6.09C19.42 7.65 20.28 9.72 20.28 11.92C20.28 16.46 16.58 20.16 12.04 20.16C10.56 20.16 9.11 19.76 7.85 19.01L7.55 18.83L4.43 19.65L5.26 16.61L5.06 16.29C4.24 14.99 3.8 13.47 3.8 11.91C3.81 7.37 7.5 3.67 12.05 3.67ZM8.53 7.33C8.37 7.33 8.1 7.39 7.87 7.64C7.64 7.89 7 8.49 7 9.71C7 10.93 7.89 12.11 8.01 12.28C8.13 12.44 9.76 14.94 12.25 16.02C12.84 16.27 13.3 16.42 13.66 16.54C14.26 16.73 14.8 16.7 15.24 16.64C15.72 16.56 16.73 16.03 16.94 15.43C17.15 14.84 17.15 14.33 17.09 14.23C17.03 14.12 16.86 14.06 16.61 13.93C16.36 13.81 15.13 13.2 14.9 13.12C14.67 13.03 14.51 12.99 14.34 13.24C14.18 13.49 13.7 14.06 13.56 14.23C13.41 14.39 13.27 14.41 13.02 14.28C12.77 14.16 11.97 13.9 11.02 13.05C10.28 12.39 9.78 11.58 9.64 11.33C9.49 11.08 9.62 10.95 9.75 10.82C9.86 10.71 10 10.53 10.12 10.39C10.25 10.24 10.29 10.14 10.37 9.98C10.45 9.81 10.41 9.67 10.35 9.55C10.29 9.42 9.82 8.27 9.62 7.79C9.43 7.33 9.23 7.39 9.08 7.38C8.93 7.38 8.75 7.37 8.58 7.37L8.53 7.33Z"/>
                    </svg>
                </div>
            `;
        }

        // 2. YouTube
        if (p === 'youtube' || t.includes('youtube') || t.includes('subscribe') || u.includes('youtube') || u.includes('youtu.be')) {
            return `
                <div style="width:${size}px; height:${size}px; border-radius:6px; background:linear-gradient(135deg, #FF0000, #C40000); display:inline-flex; align-items:center; justify-content:center; box-shadow:0 2px 6px rgba(255,0,0,0.4); flex-shrink:0; vertical-align:middle;">
                    <svg width="${Math.round(size * 0.6)}" height="${Math.round(size * 0.6)}" viewBox="0 0 24 24" fill="#FFFFFF">
                        <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
                    </svg>
                </div>
            `;
        }

        // 3. TikTok
        if (p === 'tiktok' || t.includes('tiktok') || u.includes('tiktok.com')) {
            return `
                <div style="width:${size}px; height:${size}px; border-radius:6px; background:#000000; border:1px solid rgba(255,255,255,0.2); display:inline-flex; align-items:center; justify-content:center; box-shadow:0 2px 6px rgba(0,242,254,0.3); flex-shrink:0; vertical-align:middle;">
                    <svg width="${Math.round(size * 0.55)}" height="${Math.round(size * 0.55)}" viewBox="0 0 24 24" fill="#FFFFFF">
                        <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64c.298-.002.595.042.88.13V9.4a6.33 6.33 0 0 0-1-.08A6.34 6.34 0 0 0 3 15.66a6.34 6.34 0 0 0 10.86 4.43c.27-.27.5-.56.69-.88V12.2a8.16 8.16 0 0 0 5.04 1.75v-3.47a4.85 4.85 0 0 1-3-.79v-3z"/>
                    </svg>
                </div>
            `;
        }

        // 4. Discord
        if (p === 'discord' || t.includes('discord') || u.includes('discord')) {
            return `
                <div style="width:${size}px; height:${size}px; border-radius:6px; background:linear-gradient(135deg, #5865F2, #4752C4); display:inline-flex; align-items:center; justify-content:center; box-shadow:0 2px 6px rgba(88,101,242,0.35); flex-shrink:0; vertical-align:middle;">
                    <svg width="${Math.round(size * 0.58)}" height="${Math.round(size * 0.58)}" viewBox="0 0 24 24" fill="#FFFFFF">
                        <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.894.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/>
                    </svg>
                </div>
            `;
        }

        // 5. Telegram
        if (p === 'telegram' || t.includes('telegram') || u.includes('t.me') || u.includes('telegram')) {
            return `
                <div style="width:${size}px; height:${size}px; border-radius:6px; background:linear-gradient(135deg, #2AABEE, #229ED9); display:inline-flex; align-items:center; justify-content:center; box-shadow:0 2px 6px rgba(34,158,217,0.35); flex-shrink:0; vertical-align:middle;">
                    <svg width="${Math.round(size * 0.58)}" height="${Math.round(size * 0.58)}" viewBox="0 0 24 24" fill="#FFFFFF">
                        <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69.01-.03.01-.14-.07-.19-.08-.05-.19-.02-.27 0-.12.03-1.99 1.27-5.62 3.72-.53.36-1.01.54-1.44.53-.47-.01-1.38-.27-2.06-.49-.83-.27-1.49-.42-1.43-.88.03-.24.37-.49 1.02-.75 3.99-1.74 6.66-2.89 8.02-3.46 3.82-1.6 4.62-1.88 5.14-1.89.11 0 .37.03.54.17.14.12.18.28.2.45-.02.07-.02.13-.03.2z"/>
                    </svg>
                </div>
            `;
        }

        // 6. Facebook
        if (p === 'facebook' || t.includes('facebook') || u.includes('facebook.com') || u.includes('fb.com')) {
            return `
                <div style="width:${size}px; height:${size}px; border-radius:6px; background:linear-gradient(135deg, #1877F2, #0D65D9); display:inline-flex; align-items:center; justify-content:center; box-shadow:0 2px 6px rgba(24,119,242,0.35); flex-shrink:0; vertical-align:middle;">
                    <svg width="${Math.round(size * 0.58)}" height="${Math.round(size * 0.58)}" viewBox="0 0 24 24" fill="#FFFFFF">
                        <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                    </svg>
                </div>
            `;
        }

        // 7. Twitter / X
        if (p === 'twitter' || p === 'x' || t.includes('twitter') || t.includes('x.com') || u.includes('twitter.com') || u.includes('x.com')) {
            return `
                <div style="width:${size}px; height:${size}px; border-radius:6px; background:#000000; border:1px solid rgba(255,255,255,0.2); display:inline-flex; align-items:center; justify-content:center; box-shadow:0 2px 6px rgba(255,255,255,0.15); flex-shrink:0; vertical-align:middle;">
                    <svg width="${Math.round(size * 0.55)}" height="${Math.round(size * 0.55)}" viewBox="0 0 24 24" fill="#FFFFFF">
                        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
                    </svg>
                </div>
            `;
        }

        // 8. Custom / Gift
        return `
            <div style="width:${size}px; height:${size}px; border-radius:6px; background:linear-gradient(135deg, rgba(190,255,0,0.2), rgba(190,255,0,0.05)); border:1px solid rgba(190,255,0,0.3); display:inline-flex; align-items:center; justify-content:center; flex-shrink:0; vertical-align:middle;">
                <svg width="${Math.round(size * 0.58)}" height="${Math.round(size * 0.58)}" viewBox="0 0 24 24" fill="none" stroke="#BEFF00" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="20 12 20 22 4 22 4 12"></polyline>
                    <rect x="2" y="7" width="20" height="5"></rect>
                    <line x1="12" y1="22" x2="12" y2="7"></line>
                </svg>
            </div>
        `;
    },

    async loadTasks() {
        const tbody = document.getElementById('admin-tasks-body') || document.getElementById('admin-tasks-table-body');
        if (tbody) tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:2rem"><div class="spinner" style="margin:0 auto"></div></td></tr>';

        try {
            const data = await apiGet('/api/admin_rewards.php?action=tasks');
            this.currentTasks = data.tasks || [];
            if (!tbody) return;

            if (this.currentTasks.length === 0) {
                tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:2rem; color:var(--text-muted)">No tasks created yet. Click "+ Create New Task" above.</td></tr>`;
                return;
            }

            tbody.innerHTML = this.currentTasks.map(t => {
                const icon = this.getTaskPlatformIcon(t.platform, t.title, t.action_url, 30);

                return `
                    <tr>
                        <td>
                            <div style="display:flex; align-items:center; gap:8px">
                                ${icon}
                                <span style="font-size:0.75rem; text-transform:uppercase; font-weight:700; color:var(--text-secondary)">${escapeHtml(t.platform)}</span>
                            </div>
                        </td>
                        <td>
                            <div style="font-weight:700; color:#fff">${escapeHtml(t.title)}</div>
                            <div style="font-size:0.72rem; color:var(--text-secondary); max-width:280px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap">${escapeHtml(t.description)}</div>
                        </td>
                        <td>
                            <a href="${escapeHtml(t.action_url)}" target="_blank" rel="noopener" style="font-size:0.75rem; color:var(--primary-light); text-decoration:underline; display:flex; align-items:center; gap:4px">
                                Target Link <i data-lucide="external-link" class="icon-xs"></i>
                            </a>
                        </td>
                        <td><strong style="color:var(--primary); font-family:monospace">+${t.reward_credits} Credits</strong></td>
                        <td>
                            <div style="font-size:0.75rem">
                                <span style="color:#eab308; font-weight:700">${t.pending_submissions || 0} Pending</span> • 
                                <span style="color:var(--success)">${t.approved_submissions || 0} Approved</span>
                            </div>
                        </td>
                        <td>
                            ${t.is_active ? '<span class="badge" style="background:rgba(16,185,129,0.15); color:var(--success); font-weight:700">Active</span>' : '<span class="badge" style="background:rgba(255,255,255,0.05); color:var(--text-muted)">Disabled</span>'}
                        </td>
                        <td style="text-align:right">
                            <div style="display:flex; justify-content:flex-end; gap:0.4rem">
                                <button class="btn btn-ghost btn-sm" onclick="AdminDashboard.openTaskModal(${t.id})" style="padding:4px 8px; font-size:0.72rem" title="Edit Task">
                                    <i data-lucide="edit-3" class="icon-xs"></i>
                                </button>
                                <button class="btn btn-ghost btn-sm" onclick="AdminDashboard.deleteTask(${t.id})" style="color:var(--danger); padding:4px 8px; font-size:0.72rem" title="Delete Task">
                                    <i data-lucide="trash-2" class="icon-xs"></i>
                                </button>
                            </div>
                        </td>
                    </tr>
                `;
            }).join('');
            if (typeof lucide !== 'undefined') lucide.createIcons();
        } catch(e) {
            Toast.error('Failed to load reward tasks: ' + e.message);
        }
    },

    openTaskModal(taskId = null) {
        const modal = document.getElementById('admin-task-modal');
        const titleEl = document.getElementById('admin-task-modal-title');
        
        if (taskId) {
            const task = this.currentTasks.find(t => t.id == taskId);
            if (!task) return;
            document.getElementById('edit-task-id').value = task.id;
            document.getElementById('edit-task-title').value = task.title;
            document.getElementById('edit-task-desc').value = task.description;
            document.getElementById('edit-task-platform').value = task.platform;
            document.getElementById('edit-task-credits').value = task.reward_credits;
            document.getElementById('edit-task-url').value = task.action_url;
            document.getElementById('edit-task-badge').value = task.badge_text || '';
            document.getElementById('edit-task-is-active').checked = !!task.is_active;
            titleEl.textContent = 'Edit Task Bounty';
        } else {
            document.getElementById('edit-task-id').value = '';
            document.getElementById('edit-task-title').value = '';
            document.getElementById('edit-task-desc').value = '';
            document.getElementById('edit-task-platform').value = 'whatsapp';
            document.getElementById('edit-task-credits').value = '10';
            document.getElementById('edit-task-url').value = '';
            document.getElementById('edit-task-badge').value = '+10 Credits';
            document.getElementById('edit-task-is-active').checked = true;
            titleEl.textContent = 'Create Reward Task';
        }

        modal.classList.remove('hidden');
        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    closeTaskModal() {
        document.getElementById('admin-task-modal').classList.add('hidden');
    },

    async saveTask() {
        const id          = document.getElementById('edit-task-id').value;
        const title       = document.getElementById('edit-task-title').value.trim();
        const description = document.getElementById('edit-task-desc').value.trim();
        const platform    = document.getElementById('edit-task-platform').value;
        const credits     = parseInt(document.getElementById('edit-task-credits').value || '10', 10);
        const actionUrl   = document.getElementById('edit-task-url').value.trim();
        const badgeText   = document.getElementById('edit-task-badge').value.trim();
        const isActive    = document.getElementById('edit-task-is-active').checked;

        if (!title || !actionUrl) {
            Toast.error('Task title and action URL are required');
            return;
        }

        const btn = document.getElementById('btn-save-task');
        if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }

        try {
            await apiPost('/api/admin_rewards.php?action=save_task', {
                id: id || undefined,
                title,
                description,
                platform,
                reward_credits: credits,
                action_url: actionUrl,
                badge_text: badgeText,
                is_active: isActive ? 1 : 0
            });
            Toast.success(id ? 'Task bounty updated!' : 'New task bounty created!');
            this.closeTaskModal();
            await this.loadTasks();
        } catch(e) {
            Toast.error('Failed to save task: ' + e.message);
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = '<i data-lucide="check" class="icon-sm"></i> Save Task Bounty'; if (typeof lucide !== 'undefined') lucide.createIcons(); }
        }
    },

    async deleteTask(taskId) {
        if (!confirm('Are you sure you want to delete this task bounty?')) return;
        try {
            await apiPost('/api/admin_rewards.php?action=delete_task', { id: taskId });
            Toast.success('Task bounty deleted');
            await this.loadTasks();
        } catch(e) {
            Toast.error('Failed to delete task: ' + e.message);
        }
    },

    // ==========================================
    // REFERRAL NETWORK & SETTINGS
    // ==========================================
    async loadReferrals() {
        try {
            const data = await apiGet('/api/admin_rewards.php?action=referrals');
            
            // Top Stats
            const stInvites = document.getElementById('admin-ref-total-invites');
            const stCredits = document.getElementById('admin-ref-total-credits');
            const stRefRate = document.getElementById('admin-ref-rate-referrer');
            const stRefFee  = document.getElementById('admin-ref-rate-referee');

            if (stInvites) stInvites.textContent = data.total_referrals_count || '0';
            if (stCredits) stCredits.textContent = `+${data.total_credits_awarded || 0}`;
            if (stRefRate) stRefRate.textContent = data.referral_reward_credits || '10';
            if (stRefFee)  stRefFee.textContent  = data.referee_reward_credits || '5';

            // Settings inputs
            const inpRef = document.getElementById('admin-setting-ref-reward');
            const inpFee = document.getElementById('admin-setting-referee-reward');
            if (inpRef) inpRef.value = data.referral_reward_credits || 10;
            if (inpFee) inpFee.value = data.referee_reward_credits || 5;

            // Top Referrers Leaderboard
            const topBody = document.getElementById('admin-top-referrers-body');
            if (topBody) {
                const top = data.top_referrers || [];
                if (top.length === 0) {
                    topBody.innerHTML = `<tr><td colspan="4" style="text-align:center; padding:1.5rem; color:var(--text-muted)">No referrals completed yet.</td></tr>`;
                } else {
                    topBody.innerHTML = top.map((u, i) => `
                        <tr>
                            <td>
                                <div style="display:flex; align-items:center; gap:8px">
                                    <span style="font-weight:800; color:var(--primary); font-size:0.9rem">#${i+1}</span>
                                    <div>
                                        <div style="font-weight:700; color:#fff">${escapeHtml(u.name)}</div>
                                        <div style="font-size:0.72rem; color:var(--text-muted); font-family:monospace">${escapeHtml(u.email)}</div>
                                    </div>
                                </div>
                            </td>
                            <td><span class="badge" style="font-family:monospace">${u.referral_code || '-'}</span></td>
                            <td><strong style="color:#fff">${u.total_referrals} Invites</strong></td>
                            <td><strong style="color:var(--primary); font-family:monospace">+${u.total_credits_earned} Credits</strong></td>
                        </tr>
                    `).join('');
                }
            }

            // Global Referrals Log
            const logBody = document.getElementById('admin-referrals-log-body');
            if (logBody) {
                const refs = data.referrals || [];
                if (refs.length === 0) {
                    logBody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:1.5rem; color:var(--text-muted)">No referral records found.</td></tr>`;
                } else {
                    logBody.innerHTML = refs.map(r => `
                        <tr>
                            <td>
                                <div style="font-weight:700; color:#fff">${escapeHtml(r.referrer_name)}</div>
                                <div style="font-size:0.72rem; color:var(--text-muted); font-family:monospace">${escapeHtml(r.referrer_email)}</div>
                            </td>
                            <td>
                                <div style="font-weight:700; color:var(--primary-light)">${escapeHtml(r.referred_name)}</div>
                                <div style="font-size:0.72rem; color:var(--text-muted); font-family:monospace">${escapeHtml(r.referred_email)}</div>
                            </td>
                            <td><strong style="color:var(--primary); font-family:monospace">+${r.credits_awarded} Credits</strong></td>
                            <td><span class="badge" style="background:rgba(16,185,129,0.15); color:var(--success)">Completed</span></td>
                            <td style="color:var(--text-muted); font-size:0.75rem">${new Date(r.created_at).toLocaleDateString()}</td>
                        </tr>
                    `).join('');
                }
            }

            if (typeof lucide !== 'undefined') lucide.createIcons();
        } catch(e) {
            Toast.error('Failed to load referral network data: ' + e.message);
        }
    },

    async saveReferralSettings() {
        const refReward = parseInt(document.getElementById('admin-setting-ref-reward')?.value || '10', 10);
        const refereeReward = parseInt(document.getElementById('admin-setting-referee-reward')?.value || '5', 10);

        try {
            await apiPost('/api/admin_rewards.php?action=save_referral_settings', {
                referral_reward_credits: refReward,
                referee_reward_credits: refereeReward
            });
            Toast.success('Referral reward rates updated successfully!');
            await this.loadReferrals();
        } catch(e) {
            Toast.error('Failed to save referral rates: ' + e.message);
        }
    },

    // ──────────────────────────────────────────────────────────────────────────
    // GitHub Continuous Deployment & Version Control Engine
    // ──────────────────────────────────────────────────────────────────────────
    cachedCommits: [],
    currentDeployedSha: '',
    latestRemoteSha: '',

    async loadDeploymentTab(forceRefresh = false) {
        const tbody = document.getElementById('deploy-commits-tbody');
        const syncBadge = document.getElementById('deploy-sync-badge');
        const currentShaEl = document.getElementById('deploy-current-sha');
        const currentMsgEl = document.getElementById('deploy-current-msg');
        const latestShaEl = document.getElementById('deploy-latest-sha');
        const repoLabel = document.getElementById('deploy-repo-label');

        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:3rem;"><div class="spinner" style="margin:0 auto 0.5rem;"></div><span style="font-size:0.8rem; color:var(--text-muted);">${forceRefresh ? 'Checking GitHub remote repository...' : 'Loading deployment version data...'}</span></td></tr>`;
        }

        try {
            // 1. Fetch live deployment status
            const statusRes = await apiGet('/api/admin_deploy.php?action=status');
            if (statusRes.success) {
                this.currentDeployedSha = statusRes.local?.sha || '';
                this.latestRemoteSha = statusRes.latest_sha || '';

                if (currentShaEl) {
                    currentShaEl.innerHTML = `<span style="color:var(--primary); font-family:var(--font-mono); font-weight:800">${escapeHtml(statusRes.local?.short_sha || 'unknown')}</span>`;
                }
                if (currentMsgEl) {
                    currentMsgEl.textContent = statusRes.local?.message || 'Production Release';
                    currentMsgEl.title = statusRes.local?.message || '';
                }
                if (latestShaEl) {
                    latestShaEl.innerHTML = `<span style="font-family:var(--font-mono); font-weight:800">${escapeHtml(statusRes.latest_short || '-')}</span>`;
                }
                if (repoLabel && statusRes.repo) {
                    repoLabel.innerHTML = `Connected: <a href="${statusRes.repo.url}" target="_blank" style="color:var(--text-secondary); text-decoration:underline">${statusRes.repo.owner}/${statusRes.repo.repo}</a> (${statusRes.repo.branch})`;
                }

                if (syncBadge) {
                    if (statusRes.is_up_to_date) {
                        syncBadge.style.background = 'rgba(16,185,129,0.15)';
                        syncBadge.style.color = '#10b981';
                        syncBadge.textContent = 'Up to Date';
                    } else {
                        syncBadge.style.background = 'rgba(239,68,68,0.15)';
                        syncBadge.style.color = '#ef4444';
                        syncBadge.textContent = `${statusRes.behind_count} New Updates`;
                    }
                }
            }

            // 2. Fetch full commit history
            const commitsRes = await apiGet('/api/admin_deploy.php?action=commits&per_page=30');
            if (commitsRes.success && Array.isArray(commitsRes.commits)) {
                this.cachedCommits = commitsRes.commits;
                this.renderCommitsTable(this.cachedCommits, this.currentDeployedSha);
            } else {
                if (tbody) tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:2rem; color:var(--text-muted)">No commits returned from GitHub API.</td></tr>`;
            }

            if (typeof lucide !== 'undefined') lucide.createIcons();
            if (forceRefresh) Toast.success('GitHub version history synchronized!');
        } catch(e) {
            if (tbody) tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:2rem; color:var(--danger)">Failed to connect to GitHub API: ${escapeHtml(e.message)}</td></tr>`;
            Toast.error('Deployment error: ' + e.message);
        }
    },

    renderCommitsTable(commits, activeSha) {
        const tbody = document.getElementById('deploy-commits-tbody');
        if (!tbody) return;

        if (!commits || commits.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:2rem; color:var(--text-muted)">No matching commits found.</td></tr>`;
            return;
        }

        const typeBadges = {
            feature:     { label: 'FEATURE', color: 'var(--primary)', bg: 'rgba(190,255,0,0.15)' },
            bugfix:      { label: 'FIX', color: '#f87171', bg: 'rgba(239,68,68,0.15)' },
            chore:       { label: 'CHORE', color: '#60a5fa', bg: 'rgba(59,130,246,0.15)' },
            performance: { label: 'PERF', color: '#c084fc', bg: 'rgba(168,85,247,0.15)' },
            docs:        { label: 'DOCS', color: '#38bdf8', bg: 'rgba(56,189,248,0.15)' },
            refactor:    { label: 'REFACTOR', color: '#fbbf24', bg: 'rgba(245,158,11,0.15)' },
            general:     { label: 'RELEASE', color: '#94a3b8', bg: 'rgba(148,163,184,0.15)' }
        };

        tbody.innerHTML = commits.map(c => {
            const b = typeBadges[c.type] || typeBadges.general;
            const isRunning = c.is_current || (activeSha && (c.sha.startsWith(activeSha) || activeSha.startsWith(c.sha)));

            return `
                <tr style="${isRunning ? 'background:rgba(190,255,0,0.03); border-left:3px solid var(--primary);' : ''}">
                    <td>
                        <span class="badge" style="background:${b.bg}; color:${b.color}; font-size:0.65rem; font-weight:800; padding:2px 8px; letter-spacing:0.04em;">
                            ${b.label}
                        </span>
                    </td>
                    <td>
                        <a href="${c.html_url}" target="_blank" title="View commit on GitHub" style="font-family:var(--font-mono); font-size:0.8rem; font-weight:700; color:var(--text-secondary); text-decoration:none; background:rgba(255,255,255,0.05); padding:2px 6px; border-radius:4px; border:1px solid var(--border)">
                            ${escapeHtml(c.short_sha)}
                            <i data-lucide="external-link" style="width:10px; height:10px; display:inline-block; vertical-align:middle; margin-left:2px;"></i>
                        </a>
                    </td>
                    <td>
                        <div style="font-weight:700; color:#fff; font-size:0.88rem; line-height:1.35; margin-bottom:2px;">
                            ${escapeHtml(c.headline)}
                        </div>
                        ${c.message.length > c.headline.length ? `
                            <div style="font-size:0.75rem; color:var(--text-muted); line-height:1.3; max-width:650px; white-space:pre-line; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;">
                                ${escapeHtml(c.message.replace(c.headline, '').trim())}
                            </div>
                        ` : ''}
                    </td>
                    <td>
                        <div style="display:flex; align-items:center; gap:8px;">
                            <img src="${c.author_avatar}" alt="${escapeHtml(c.author_name)}" style="width:22px; height:22px; border-radius:50%; object-fit:cover; border:1px solid var(--border)">
                            <span style="font-size:0.8rem; font-weight:600; color:#fff;">${escapeHtml(c.author_name)}</span>
                        </div>
                    </td>
                    <td>
                        <div style="font-size:0.8rem; font-weight:600; color:var(--text-secondary);" title="${escapeHtml(c.formatted_date)}">
                            ${escapeHtml(c.relative_time)}
                        </div>
                        <div style="font-size:0.7rem; color:var(--text-muted);">${escapeHtml(c.formatted_date.split('-')[0])}</div>
                    </td>
                    <td style="text-align:right;">
                        ${isRunning ? `
                            <span class="badge" style="background:rgba(190,255,0,0.15); color:var(--primary); font-size:0.72rem; font-weight:800; padding:4px 10px; display:inline-flex; align-items:center; gap:5px;">
                                <i data-lucide="check-circle" style="width:12px; height:12px;"></i> Active Version
                            </span>
                        ` : `
                            <button type="button" class="btn btn-ghost btn-sm" onclick="AdminDashboard.openDeployModal('${c.sha}', '${escapeHtml(c.headline.replace(/'/g, "\\'"))}', '${escapeHtml(c.author_name)}', '${escapeHtml(c.formatted_date)}')" style="font-size:0.75rem; font-weight:700; border:1px solid var(--border); color:var(--primary-light);">
                                <i data-lucide="upload-cloud" class="icon-xs"></i> Deploy / Switch
                            </button>
                        `}
                    </td>
                </tr>
            `;
        }).join('');

        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    filterCommits() {
        const query = (document.getElementById('deploy-search-commits')?.value || '').toLowerCase().trim();
        if (!query) {
            this.renderCommitsTable(this.cachedCommits, this.currentDeployedSha);
            return;
        }

        const filtered = this.cachedCommits.filter(c => 
            c.message.toLowerCase().includes(query) ||
            c.short_sha.toLowerCase().includes(query) ||
            c.author_name.toLowerCase().includes(query)
        );

        this.renderCommitsTable(filtered, this.currentDeployedSha);
    },

    openDeployModal(sha, headline, author, date) {
        const modal = document.getElementById('admin-deploy-modal');
        const shaInput = document.getElementById('deploy-target-sha');
        const shaPill = document.getElementById('deploy-modal-sha-pill');
        const msgEl = document.getElementById('deploy-modal-msg');
        const authorEl = document.getElementById('deploy-modal-author');
        const dateEl = document.getElementById('deploy-modal-date');
        const progress = document.getElementById('deploy-modal-progress');
        const actions = document.getElementById('deploy-modal-actions');

        if (!modal) return;

        if (shaInput) shaInput.value = sha;
        if (shaPill) shaPill.textContent = sha.substring(0, 7);
        if (msgEl) msgEl.textContent = headline;
        if (authorEl) authorEl.textContent = 'Author: ' + author;
        if (dateEl) dateEl.textContent = 'Date: ' + date;

        if (progress) progress.classList.add('hidden');
        if (actions) actions.style.display = 'flex';

        modal.classList.remove('hidden');
        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    closeDeployModal() {
        const modal = document.getElementById('admin-deploy-modal');
        if (modal) modal.classList.add('hidden');
    },

    async executeDeploy() {
        const targetSha = document.getElementById('deploy-target-sha')?.value;
        if (!targetSha) {
            Toast.error('Target commit SHA is missing.');
            return;
        }

        const progress = document.getElementById('deploy-modal-progress');
        const actions = document.getElementById('deploy-modal-actions');
        const confirmBtn = document.getElementById('btn-confirm-deploy');

        if (progress) progress.classList.remove('hidden');
        if (actions) actions.style.display = 'none';

        try {
            const res = await apiPost('/api/admin_deploy.php?action=deploy', { sha: targetSha });
            if (res.success) {
                Toast.success(res.message || `Version ${targetSha.substring(0,7)} deployed successfully!`);
                this.closeDeployModal();
                await this.loadDeploymentTab(false);
            } else {
                Toast.error(res.error || 'Deployment failed.');
                if (progress) progress.classList.add('hidden');
                if (actions) actions.style.display = 'flex';
            }
        } catch(e) {
            Toast.error('Deployment error: ' + e.message);
            if (progress) progress.classList.add('hidden');
            if (actions) actions.style.display = 'flex';
        }
    },

    deployLatestVersion() {
        if (!this.cachedCommits || this.cachedCommits.length === 0) {
            Toast.error('No commits available. Please click "Check for Updates" first.');
            return;
        }

        const latest = this.cachedCommits[0];
        if (latest.sha === this.currentDeployedSha || this.currentDeployedSha.startsWith(latest.sha)) {
            Toast.info('Your system is already running the latest GitHub release!');
            return;
        }

        this.openDeployModal(latest.sha, latest.headline, latest.author_name, latest.formatted_date);
    },

    /* =========================================================================
       ADMIN GENERATED VIDEOS MANAGEMENT
       ========================================================================= */
    videoDebounceTimer: null,
    currentVideosPage: 1,

    filterVideosDebounced() {
        clearTimeout(this.videoDebounceTimer);
        this.videoDebounceTimer = setTimeout(() => {
            this.loadVideosTab(1);
        }, 280);
    },

    async loadVideosTab(page = 1) {
        this.currentVideosPage = page;
        const tbody = document.getElementById('admin-videos-body');
        const pagination = document.getElementById('admin-videos-pagination');
        if (!tbody) return;

        tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:3rem;"><div class="spinner" style="margin:0 auto 10px;"></div><p class="text-muted" style="font-size:0.8rem;">Loading videos...</p></td></tr>`;
        if (pagination) pagination.innerHTML = '';

        const q = (document.getElementById('admin-video-search-input')?.value || '').trim();
        const status = document.getElementById('admin-video-status-filter')?.value || '';

        try {
            const data = await apiGet(`/api/admin.php?action=videos&page=${page}&limit=15&q=${encodeURIComponent(q)}&status=${encodeURIComponent(status)}`);
            const videos = data.videos || [];
            const total = data.total || 0;

            if (videos.length === 0) {
                tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:3rem; color:var(--text-muted);">No generated videos found matching your filter criteria.</td></tr>`;
                return;
            }

            tbody.innerHTML = videos.map(v => {
                const ratio = v.aspect_ratio || '16:9';
                const isComplete = v.status === 'completed' && Boolean(v.video_url || v.video_path);
                const isRendering = ['rendering', 'pending', 'assets', 'audio', 'queued', 'processing'].includes(v.status);
                const isFailed = v.status === 'failed';

                let statusBadge = `<span class="badge" style="background:rgba(56,189,248,0.15); color:#38bdf8; font-weight:700;">${escapeHtml(v.status)}</span>`;
                if (isComplete) {
                    statusBadge = `<span class="badge" style="background:rgba(16,185,129,0.15); color:var(--success); font-weight:700;">Completed</span>`;
                } else if (isRendering) {
                    statusBadge = `<span class="badge" style="background:rgba(190,255,0,0.15); color:var(--primary); font-weight:700;">Rendering ${v.progress || 0}%</span>`;
                } else if (isFailed) {
                    statusBadge = `<span class="badge" style="background:rgba(239,68,68,0.15); color:var(--danger); font-weight:700;">Failed</span>`;
                }

                const thumbImg = v.thumbnail_url 
                    ? `<img src="${v.thumbnail_url}" style="width:64px; height:36px; object-fit:cover; border-radius:4px; border:1px solid rgba(255,255,255,0.1);" alt="">`
                    : `<div style="width:64px; height:36px; border-radius:4px; background:rgba(255,255,255,0.05); display:flex; align-items:center; justify-content:center; color:var(--text-muted);"><i data-lucide="video" class="icon-xs"></i></div>`;

                return `
                    <tr>
                        <td style="width:75px; vertical-align:middle;">
                            <div style="cursor:pointer;" onclick="${isComplete ? `AdminDashboard.playAdminVideo(${escapeHtml(JSON.stringify(String(v.video_url || '')))}, ${escapeHtml(JSON.stringify(String(v.title || v.topic || '')))})` : ''}">
                                ${thumbImg}
                            </div>
                        </td>
                        <td>
                            <div style="font-weight:700; color:#fff; max-width:280px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(v.title || v.topic)}">${escapeHtml(v.title || v.topic || 'Untitled Video')}</div>
                            <div style="font-size:0.72rem; color:var(--text-muted); font-family:var(--font-mono);">${escapeHtml(v.id)}</div>
                        </td>
                        <td>
                            <div style="font-weight:600; color:var(--text-primary);">${escapeHtml(v.user_name || 'Anonymous')}</div>
                            <div style="font-size:0.72rem; color:var(--text-muted);">${escapeHtml(v.user_email || '')}</div>
                        </td>
                        <td>
                            <span class="badge" style="background:rgba(255,255,255,0.06); font-family:var(--font-mono); font-size:0.7rem;">${ratio}</span>
                        </td>
                        <td>${statusBadge}</td>
                        <td>
                            <div style="font-size:0.8rem; font-weight:600;">${v.duration ? formatDuration(v.duration) : '-'}</div>
                            <div style="font-size:0.7rem; color:var(--text-muted);">${v.file_size ? formatBytes(v.file_size) : ''}</div>
                        </td>
                        <td style="font-size:0.75rem; color:var(--text-muted);">${formatDate(v.created_at)}</td>
                        <td style="text-align:right;">
                            <div style="display:inline-flex; gap:6px; align-items:center;">
                                ${isComplete ? `
                                    <button class="btn btn-primary btn-sm btn-icon" onclick="AdminDashboard.playAdminVideo(${escapeHtml(JSON.stringify(String(v.video_url || '')))}, ${escapeHtml(JSON.stringify(String(v.title || v.topic || '')))})" title="Play Video">
                                        <i data-lucide="play" class="icon-xs"></i>
                                    </button>
                                    <a href="${v.video_url}" download class="btn btn-ghost btn-sm btn-icon" style="border:1px solid var(--border);" title="Download MP4">
                                        <i data-lucide="download" class="icon-xs"></i>
                                    </a>
                                ` : ''}
                                <a href="editor?id=${v.id}" target="_blank" class="btn btn-ghost btn-sm btn-icon" style="border:1px solid var(--border);" title="Open Studio Editor">
                                    <i data-lucide="edit-3" class="icon-xs"></i>
                                </a>
                                <button class="btn btn-ghost btn-sm btn-icon" style="border:1px solid var(--border); color:var(--danger);" onclick="AdminDashboard.deleteAdminVideo('${v.id}')" title="Delete Video">
                                    <i data-lucide="trash-2" class="icon-xs"></i>
                                </button>
                            </div>
                        </td>
                    </tr>
                `;
            }).join('');

            this.renderAdminVideosPagination(total, page, 15);
            if (typeof lucide !== 'undefined') lucide.createIcons();
        } catch (e) {
            console.error('Admin videos load error:', e);
            tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:2rem; color:var(--danger)">Error loading videos: ${escapeHtml(e.message)}</td></tr>`;
        }
    },

    renderAdminVideosPagination(total, currentPage, limit) {
        const pagination = document.getElementById('admin-videos-pagination');
        if (!pagination) return;
        const totalPages = Math.ceil(total / limit);
        if (totalPages <= 1) {
            pagination.innerHTML = '';
            return;
        }

        let html = `
            <button class="btn btn-ghost btn-sm" ${currentPage <= 1 ? 'disabled style="opacity:0.4; pointer-events:none;"' : ''} onclick="AdminDashboard.loadVideosTab(${currentPage - 1})">
                <i data-lucide="chevron-left" class="icon-xs"></i> Prev
            </button>
            <span style="font-size:0.8rem; color:var(--text-muted); padding:0 8px;">Page ${currentPage} of ${totalPages} (${total} total videos)</span>
            <button class="btn btn-ghost btn-sm" ${currentPage >= totalPages ? 'disabled style="opacity:0.4; pointer-events:none;"' : ''} onclick="AdminDashboard.loadVideosTab(${currentPage + 1})">
                Next <i data-lucide="chevron-right" class="icon-xs"></i>
            </button>
        `;

        pagination.innerHTML = html;
        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    playAdminVideo(videoUrl, title) {
        let modal = document.getElementById('admin-video-player-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'admin-video-player-modal';
            modal.className = 'video-preview-modal-backdrop';
            modal.onclick = (e) => { if (e.target === modal) AdminDashboard.closeAdminVideoModal(); };
            modal.innerHTML = `
                <div class="video-preview-modal-box" onclick="event.stopPropagation()">
                    <div class="video-preview-modal-header">
                        <h4 id="admin-modal-video-title" style="font-size:0.95rem; font-weight:700; color:#fff; margin:0;">Video Preview</h4>
                        <button type="button" class="btn btn-ghost btn-icon" onclick="AdminDashboard.closeAdminVideoModal()" style="border-radius:50%; width:32px; height:32px; padding:0;">
                            <i data-lucide="x" class="icon-xs"></i>
                        </button>
                    </div>
                    <div class="video-preview-player-wrap">
                        <video id="admin-modal-video-el" controls playsinline autoplay style="width:100%; height:100%; max-height:65vh;"></video>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);
        }

        const videoEl = document.getElementById('admin-modal-video-el');
        const titleEl = document.getElementById('admin-modal-video-title');
        if (titleEl) titleEl.textContent = title || 'Video Preview';
        if (videoEl) {
            videoEl.src = videoUrl;
            videoEl.load();
            videoEl.play().catch(() => {});
        }
        modal.classList.remove('hidden');
        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    closeAdminVideoModal() {
        const modal = document.getElementById('admin-video-player-modal');
        const videoEl = document.getElementById('admin-modal-video-el');
        if (videoEl) {
            videoEl.pause();
            videoEl.src = '';
        }
        if (modal) modal.classList.add('hidden');
    },

    async deleteAdminVideo(videoId) {
        if (!confirm('Delete this video and all related audio/subtitles/files permanently?')) return;
        try {
            await apiDelete(`/api/history.php?video_id=${videoId}`);
            Toast.success('Video deleted permanently');
            this.loadVideosTab(this.currentVideosPage);
        } catch (e) {
            Toast.error(e.message);
        }
    }
};

