terraform {
  required_version = ">= 1.6.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

data "aws_caller_identity" "current" {}

locals {
  name = "zaalima-${var.environment}"
  common_tags = {
    Application = "zaalima"
    Environment = var.environment
    ManagedBy   = "terraform"
  }
}

resource "aws_ecr_repository" "backend" {
  name                 = "${local.name}-backend"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
  encryption_configuration { encryption_type = "AES256" }
  tags = local.common_tags
}

resource "aws_ecr_repository" "realtime" {
  name                 = "${local.name}-realtime"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
  encryption_configuration { encryption_type = "AES256" }
  tags = local.common_tags
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/ecs/${local.name}/api"
  retention_in_days = var.log_retention_days
  tags              = local.common_tags
}
resource "aws_cloudwatch_log_group" "worker" {
  name              = "/ecs/${local.name}/worker"
  retention_in_days = var.log_retention_days
  tags              = local.common_tags
}
resource "aws_cloudwatch_log_group" "realtime" {
  name              = "/ecs/${local.name}/realtime"
  retention_in_days = var.log_retention_days
  tags              = local.common_tags
}

resource "aws_ecs_cluster" "this" {
  name = local.name
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
  tags = local.common_tags
}

resource "aws_iam_role" "task_execution" {
  for_each = {
    api      = [var.mongodb_uri_secret_arn, var.admin_secret_arn]
    worker   = [var.mongodb_uri_secret_arn]
    realtime = [var.mongodb_uri_secret_arn]
  }
  name = "${local.name}-${each.key}-execution"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "ecs-tasks.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
  tags = local.common_tags
}

resource "aws_iam_role_policy_attachment" "task_execution" {
  for_each   = aws_iam_role.task_execution
  role       = each.value.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_role_policy" "read_app_secrets" {
  for_each = aws_iam_role.task_execution
  name     = "read-app-secrets"
  role     = each.value.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["secretsmanager:GetSecretValue"]
      Resource = each.value
    }]
  })
}

resource "aws_security_group" "alb" {
  name        = "${local.name}-alb"
  description = "Public HTTPS entry for the Zaalima application"
  vpc_id      = var.vpc_id
  ingress {
    description = "HTTPS"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = var.allowed_client_cidrs
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
  tags = local.common_tags
}

resource "aws_security_group" "tasks" {
  name        = "${local.name}-tasks"
  description = "Only the application load balancer can reach HTTP services"
  vpc_id      = var.vpc_id
  ingress {
    description     = "API and worker traffic from ALB"
    from_port       = 3000
    to_port         = 3000
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }
  ingress {
    description     = "Realtime traffic from ALB"
    from_port       = 8080
    to_port         = 8080
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
  tags = local.common_tags
}

resource "aws_security_group" "workers" {
  name        = "${local.name}-workers"
  description = "Workflow workers have no inbound network ports"
  vpc_id      = var.vpc_id
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
  tags = local.common_tags
}

resource "aws_lb" "app" {
  name               = substr(replace(local.name, "-", ""), 0, 28)
  load_balancer_type = "application"
  internal           = false
  subnets            = var.public_subnet_ids
  security_groups    = [aws_security_group.alb.id]
  idle_timeout       = 300
  tags               = local.common_tags
}

resource "aws_lb_target_group" "api" {
  name        = substr("${local.name}-api", 0, 32)
  port        = 3000
  protocol    = "HTTP"
  vpc_id      = var.vpc_id
  target_type = "ip"
  health_check {
    path     = "/healthz"
    matcher  = "200"
    interval = 30
  }
  tags = local.common_tags
}
resource "aws_lb_target_group" "realtime" {
  name        = substr("${local.name}-ws", 0, 32)
  port        = 8080
  protocol    = "HTTP"
  vpc_id      = var.vpc_id
  target_type = "ip"
  health_check {
    path     = "/health"
    matcher  = "200-499"
    interval = 30
  }
  tags = local.common_tags
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.app.arn
  port              = 443
  protocol          = "HTTPS"
  certificate_arn   = var.acm_certificate_arn
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }
}

resource "aws_lb_listener_rule" "websocket" {
  listener_arn = aws_lb_listener.https.arn
  priority     = 10
  condition {
    path_pattern { values = ["/ws", "/ws/*"] }
  }
  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.realtime.arn
  }
}

resource "aws_ecs_task_definition" "api" {
  family                   = "${local.name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "1024"
  memory                   = "2048"
  execution_role_arn       = aws_iam_role.task_execution["api"].arn
  container_definitions = jsonencode([{
    name = "api", image = "${aws_ecr_repository.backend.repository_url}:${var.backend_image_tag}", essential = true
    portMappings = [{ containerPort = 3000, protocol = "tcp" }]
    environment = [
      { name = "PORT", value = "3000" }, { name = "SANDBOX_PORT", value = "4001" },
      { name = "WORKFLOW_EVENT_LISTENER_ENABLED", value = "false" },
      { name = "MONGODB_DB", value = var.mongodb_db },
      { name = "WORKFLOW_EVENTS_COLLECTION", value = "workflowEvents" },
      { name = "WS_ALLOWED_ORIGINS", value = "https://${var.app_domain}" }
    ]
    secrets = [
      { name = "MONGODB_URI", valueFrom = var.mongodb_uri_secret_arn },
      { name = "ADMIN_SECRET", valueFrom = var.admin_secret_arn }
    ]
    logConfiguration = { logDriver = "awslogs", options = { "awslogs-group" = aws_cloudwatch_log_group.api.name, "awslogs-region" = var.aws_region, "awslogs-stream-prefix" = "api" } }
    healthCheck = { command = ["CMD-SHELL", "node -e \"fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\""], interval = 30, timeout = 5, retries = 3, startPeriod = 60 }
  }])
  tags = local.common_tags
}

resource "aws_ecs_task_definition" "worker" {
  family                   = "${local.name}-worker"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "1024"
  memory                   = "2048"
  execution_role_arn       = aws_iam_role.task_execution["worker"].arn
  container_definitions = jsonencode([{
    name = "workflow-worker", image = "${aws_ecr_repository.backend.repository_url}:${var.backend_image_tag}", essential = true
    command = ["node", "--no-node-snapshot", "worker.js"]
    environment = [
      { name = "PORT", value = "3000" }, { name = "SANDBOX_PORT", value = "4001" },
      { name = "MONGODB_DB", value = var.mongodb_db },
      { name = "WORKFLOW_EVENTS_COLLECTION", value = "workflowEvents" }
    ]
    secrets = [{ name = "MONGODB_URI", valueFrom = var.mongodb_uri_secret_arn }]
    logConfiguration = { logDriver = "awslogs", options = { "awslogs-group" = aws_cloudwatch_log_group.worker.name, "awslogs-region" = var.aws_region, "awslogs-stream-prefix" = "worker" } }
  }])
  tags = local.common_tags
}

resource "aws_ecs_task_definition" "realtime" {
  family                   = "${local.name}-realtime"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "512"
  memory                   = "1024"
  execution_role_arn       = aws_iam_role.task_execution["realtime"].arn
  container_definitions = jsonencode([{
    name = "realtime", image = "${aws_ecr_repository.realtime.repository_url}:${var.realtime_image_tag}", essential = true
    portMappings = [{ containerPort = 8080, protocol = "tcp" }]
    environment = [
      { name = "WS_PORT", value = "8080" }, { name = "MONGODB_DB", value = var.mongodb_db },
      { name = "WORKFLOW_EVENTS_COLLECTION", value = "workflowEvents" },
      { name = "WS_ALLOWED_ORIGINS", value = "https://${var.app_domain}" }
    ]
    secrets = [{ name = "MONGODB_URI", valueFrom = var.mongodb_uri_secret_arn }]
    logConfiguration = { logDriver = "awslogs", options = { "awslogs-group" = aws_cloudwatch_log_group.realtime.name, "awslogs-region" = var.aws_region, "awslogs-stream-prefix" = "realtime" } }
    healthCheck = { command = ["CMD-SHELL", "node -e \"const s=require('node:net').connect(8080,'127.0.0.1');s.on('connect',()=>{s.end();process.exit(0)});s.on('error',()=>process.exit(1))\""], interval = 30, timeout = 5, retries = 3, startPeriod = 30 }
  }])
  tags = local.common_tags
}

resource "aws_ecs_service" "api" {
  name                              = "api"
  cluster                           = aws_ecs_cluster.this.id
  task_definition                   = aws_ecs_task_definition.api.arn
  desired_count                     = var.api_desired_count
  launch_type                       = "FARGATE"
  enable_execute_command            = false
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  network_configuration {
    subnets          = var.private_subnet_ids
    security_groups  = [aws_security_group.tasks.id]
    assign_public_ip = false
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 3000
  }
  depends_on = [aws_iam_role_policy.read_app_secrets, aws_lb_listener.https]
  tags = local.common_tags
}

resource "aws_ecs_service" "worker" {
  name                               = "workflow-workers"
  cluster                            = aws_ecs_cluster.this.id
  task_definition                    = aws_ecs_task_definition.worker.arn
  desired_count                      = var.worker_min_count
  launch_type                        = "FARGATE"
  enable_execute_command             = false
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  network_configuration {
    subnets          = var.private_subnet_ids
    security_groups  = [aws_security_group.workers.id]
    assign_public_ip = false
  }
  lifecycle {
    ignore_changes = [desired_count]
  }
  depends_on = [aws_iam_role_policy.read_app_secrets]
  tags = local.common_tags
}

resource "aws_ecs_service" "realtime" {
  name                               = "realtime"
  cluster                            = aws_ecs_cluster.this.id
  task_definition                    = aws_ecs_task_definition.realtime.arn
  desired_count                      = var.realtime_desired_count
  launch_type                        = "FARGATE"
  enable_execute_command             = false
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  network_configuration {
    subnets          = var.private_subnet_ids
    security_groups  = [aws_security_group.tasks.id]
    assign_public_ip = false
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.realtime.arn
    container_name   = "realtime"
    container_port   = 8080
  }
  depends_on = [aws_iam_role_policy.read_app_secrets, aws_lb_listener.https]
  tags = local.common_tags
}

resource "aws_appautoscaling_target" "workers" {
  min_capacity       = var.worker_min_count
  max_capacity       = var.worker_max_count
  resource_id        = "service/${aws_ecs_cluster.this.name}/${aws_ecs_service.worker.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  service_namespace  = "ecs"
}

resource "aws_appautoscaling_policy" "workers_cpu" {
  name               = "${local.name}-worker-cpu"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.workers.resource_id
  scalable_dimension = aws_appautoscaling_target.workers.scalable_dimension
  service_namespace  = aws_appautoscaling_target.workers.service_namespace
  target_tracking_scaling_policy_configuration {
    target_value       = 65
    scale_in_cooldown  = 300
    scale_out_cooldown = 30
    predefined_metric_specification { predefined_metric_type = "ECSServiceAverageCPUUtilization" }
  }
}
