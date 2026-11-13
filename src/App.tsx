import './App.css';
import WorkflowCanvas from './features/workflow/components/WorkflowCanvas';

const workflows = [
  {
    name: 'Employee Onboarding',
    description: 'Employee registration and account setup',
    status: 'Active',
    runs: 124,
  },
  {
    name: 'Payment Processing',
    description: 'Payment validation and confirmation',
    status: 'Active',
    runs: 86,
  },
  {
    name: 'Email Notifications',
    description: 'Automated email notification workflow',
    status: 'Failed',
    runs: 42,
  },
]

function App() {
  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">Z</div>
          <span>Zaalima<span className="brand-light">Flow</span></span>
        </div>

        <p className="menu-label">MAIN MENU</p>

        <nav className="navigation">
          <a className="nav-item active" href="#dashboard">
            <i className='bi bi-grid-1x2'></i> Dashboard
          </a>
          <a className="nav-item" href="#workflows">
            <i className='bi bi-diagram-3'></i> Workflows
          </a>
          <a className="nav-item" href="#executions">
            <i className='bi bi-clock-history'></i> Executions
          </a>
          <a className="nav-item" href="#monitoring">
            <i className='bi bi-bar-chart'></i> Monitoring
          </a>
          <a className="nav-item" href="#settings">
            <i className='bi bi-gear'></i> Settings
          </a>
        </nav>

        <div className="sidebar-bottom">
          <div className="user-avatar">RK</div>
          <div>
            <strong>Ramakrishna</strong>
            <small>Frontend</small>
          </div>
        </div>
      </aside>

      <main className="main-content" id="dashboard">
        <header className="topbar">
          <div>
            <h2>Dashboard</h2>
            <p>Welcome back! Here's your workflow overview.</p>
          </div>
          <button className="create-button">+ Create Workflow</button>
        </header>

        <section className="stats-grid">
          <div className="stat-card">
            <span className="stat-icon purple">
               <i className="bi bi-diagram-3"></i>
            </span>
            <p>Total Workflows</p>
            <h2>24</h2>
            <small>All registered workflows</small>
          </div>

          <div className="stat-card">
            <span className="stat-icon blue">
              <i className="bi bi-activity"></i>
            </span>
            <p>Total Executions</p>
            <h2>1,284</h2>
            <small>Across all workflows</small>
          </div>

          <div className="stat-card">
            <span className="stat-icon green">
              <i className="bi bi-check-circle"></i>
            </span>
            <p>Successful</p>
            <h2>1,192</h2>
            <small>92.8% success rate</small>
          </div>

          <div className="stat-card">
            <span className="stat-icon red">
              <i className="bi bi-exclamation-triangle"></i>
            </span>
            <p>Failed</p>
            <h2>92</h2>
            <small>Needs attention</small>
          </div>
        </section>

        <section className="workflow-section" id="workflows">
          <div className="section-heading">
            <div>
              <h3>Recent Workflows</h3>
              <p>Monitor and manage your workflows</p>
            </div>
            <button className="view-button">View all →</button>
          </div>

          <div className="workflow-list">
            {workflows.map((workflow) => (
              <div className="workflow-row" key={workflow.name}>
                <div className="workflow-symbol">
                   <i className="bi bi-person-plus"></i>
                </div>

                <div className="workflow-info">
                  <strong>{workflow.name}</strong>
                  <small>{workflow.description}</small>
                </div>

                <span
                  className={`status ${
                    workflow.status === 'Active' ? 'success' : 'failure'
                  }`}
                >
                  {workflow.status}
                </span>

                <div className="run-count">
                  <strong>{workflow.runs}</strong>
                  <small>Executions</small>
                </div>

                <button className="more-button">•••</button>
              </div>
            ))}
          </div>
        </section>
        {/* Canvas display */}
        <section className="workflow-section">
         <div className="section-heading">
          <div>
           <h3>Workflow Builder</h3>
           <p>Design and connect your workflow nodes</p>
         </div>
          <button className="create-button">Save Workflow</button>
         </div>
            <WorkflowCanvas />
        </section>
        <section className="bottom-section" id="monitoring">
          <div className="info-panel">
            <h3>Workflow Activity</h3>
            <p>Your workflow execution activity will appear here.</p>
            <div className="empty-chart">
              <span>Execution Analytics</span>
              <div className="chart-bars">
                {[45, 70, 55, 90, 65, 80, 50, 100, 72, 60, 85, 68].map(
                  (height, index) => (
                    <div
                      key={index}
                      className="chart-bar"
                      style={{ height: `${height}%` }}
                    />
                  )
                )}
              </div>
              <small>Sample dashboard data</small>
            </div>
          </div>

          <div className="info-panel" id="executions">
            <h3>System Status</h3>
            <p>Current platform overview</p>
            <div className="system-status">
              <span className="online-dot" />
              <strong>Frontend Application</strong>
              <span className="online-text">Online</span>
            </div>
            <div className="system-status">
              <span className="online-dot" />
              <strong>Workflow Engine</strong>
              <span className="pending-text">Integration Pending</span>
            </div>
            <div className="system-status">
              <span className="online-dot" />
              <strong>WebSocket Service</strong>
              <span className="pending-text">Integration Pending</span>
            </div>
          </div>
        </section>

        <footer>
          ZaalimaFlow · Distributed Workflow & Saga Orchestration Engine
        </footer>
      </main>
    </div>
  )
}

export default App
