"""Real-world OpenAPI 3.1 starter specification templates for immediate release impact analysis."""

import json

SPEC_PRESETS = [
    {
        "id": "users-service",
        "name": "Users & Profile Service",
        "description": "Removes email & adds avatar_url on GET /users/{id}, impacting Mobile App and downstream analytics.",
        "baseline": json.dumps(
            {
                "openapi": "3.1.0",
                "info": {"title": "Users & Profile API", "version": "1.0.0"},
                "paths": {
                    "/users/{id}": {
                        "get": {
                            "summary": "Fetch user profile",
                            "parameters": [
                                {"name": "id", "in": "path", "required": True, "schema": {"type": "string"}}
                            ],
                            "responses": {
                                "200": {
                                    "description": "User record",
                                    "content": {
                                        "application/json": {
                                            "schema": {
                                                "type": "object",
                                                "required": ["id", "name"],
                                                "properties": {
                                                    "id": {"type": "string"},
                                                    "name": {"type": "string"},
                                                    "email": {"type": "string"},
                                                },
                                            }
                                        }
                                    },
                                }
                            },
                        }
                    }
                },
            },
            indent=2,
        ),
        "proposed": json.dumps(
            {
                "openapi": "3.1.0",
                "info": {"title": "Users & Profile API", "version": "1.1.0"},
                "paths": {
                    "/users/{id}": {
                        "get": {
                            "summary": "Fetch user profile",
                            "parameters": [
                                {"name": "id", "in": "path", "required": True, "schema": {"type": "string"}}
                            ],
                            "responses": {
                                "200": {
                                    "description": "User record",
                                    "content": {
                                        "application/json": {
                                            "schema": {
                                                "type": "object",
                                                "required": ["id", "name"],
                                                "properties": {
                                                    "id": {"type": "string"},
                                                    "name": {"type": "string"},
                                                    "avatar_url": {"type": "string"},
                                                },
                                            }
                                        }
                                    },
                                }
                            },
                        }
                    }
                },
            },
            indent=2,
        ),
    },
    {
        "id": "payments-checkout",
        "name": "Payments & Checkout API",
        "description": "Multi-change release: changes amount type (integer -> string), drops receipt_url, and adds a required idempotency_key.",
        "baseline": json.dumps(
            {
                "openapi": "3.1.0",
                "info": {"title": "Payments Checkout API", "version": "2.0.0"},
                "paths": {
                    "/checkout": {
                        "post": {
                            "summary": "Create payment intent",
                            "requestBody": {
                                "required": True,
                                "content": {
                                    "application/json": {
                                        "schema": {
                                            "type": "object",
                                            "required": ["order_id", "amount"],
                                            "properties": {
                                                "order_id": {"type": "string"},
                                                "amount": {"type": "integer"},
                                            },
                                        }
                                    }
                                },
                            },
                            "responses": {
                                "200": {
                                    "description": "Checkout confirmation",
                                    "content": {
                                        "application/json": {
                                            "schema": {
                                                "type": "object",
                                                "required": ["payment_intent_id", "status"],
                                                "properties": {
                                                    "payment_intent_id": {"type": "string"},
                                                    "amount": {"type": "integer"},
                                                    "status": {"type": "string"},
                                                    "receipt_url": {"type": "string"},
                                                },
                                            }
                                        }
                                    },
                                }
                            },
                        }
                    }
                },
            },
            indent=2,
        ),
        "proposed": json.dumps(
            {
                "openapi": "3.1.0",
                "info": {"title": "Payments Checkout API", "version": "2.1.0"},
                "paths": {
                    "/checkout": {
                        "post": {
                            "summary": "Create payment intent",
                            "parameters": [
                                {
                                    "name": "idempotency_key",
                                    "in": "header",
                                    "required": True,
                                    "schema": {"type": "string"},
                                }
                            ],
                            "requestBody": {
                                "required": True,
                                "content": {
                                    "application/json": {
                                        "schema": {
                                            "type": "object",
                                            "required": ["order_id", "amount"],
                                            "properties": {
                                                "order_id": {"type": "string"},
                                                "amount": {"type": "integer"},
                                            },
                                        }
                                    }
                                },
                            },
                            "responses": {
                                "200": {
                                    "description": "Checkout confirmation",
                                    "content": {
                                        "application/json": {
                                            "schema": {
                                                "type": "object",
                                                "required": ["payment_intent_id", "status"],
                                                "properties": {
                                                    "payment_intent_id": {"type": "string"},
                                                    "amount": {"type": "string"},
                                                    "status": {"type": "string"},
                                                    "currency": {"type": "string"},
                                                },
                                            }
                                        }
                                    },
                                }
                            },
                        }
                    }
                },
            },
            indent=2,
        ),
    },
    {
        "id": "orders-fulfillment",
        "name": "Orders & Fulfillment API",
        "description": "Removes DELETE /orders/{id}, drops tracking_code from GET /orders/{id}, and adds GET /orders/{id}/timeline.",
        "baseline": json.dumps(
            {
                "openapi": "3.1.0",
                "info": {"title": "Orders & Fulfillment API", "version": "1.4.0"},
                "paths": {
                    "/orders/{id}": {
                        "get": {
                            "responses": {
                                "200": {
                                    "description": "Order details",
                                    "content": {
                                        "application/json": {
                                            "schema": {
                                                "type": "object",
                                                "required": ["order_id", "status"],
                                                "properties": {
                                                    "order_id": {"type": "string"},
                                                    "status": {"type": "string"},
                                                    "tracking_code": {"type": "string"},
                                                },
                                            }
                                        }
                                    },
                                }
                            }
                        },
                        "delete": {
                            "responses": {
                                "200": {
                                    "description": "Cancelled",
                                    "content": {
                                        "application/json": {
                                            "schema": {
                                                "type": "object",
                                                "properties": {"cancelled": {"type": "boolean"}},
                                            }
                                        }
                                    },
                                }
                            }
                        },
                    }
                },
            },
            indent=2,
        ),
        "proposed": json.dumps(
            {
                "openapi": "3.1.0",
                "info": {"title": "Orders & Fulfillment API", "version": "2.0.0"},
                "paths": {
                    "/orders/{id}": {
                        "get": {
                            "responses": {
                                "200": {
                                    "description": "Order details",
                                    "content": {
                                        "application/json": {
                                            "schema": {
                                                "type": "object",
                                                "required": ["order_id", "status"],
                                                "properties": {
                                                    "order_id": {"type": "string"},
                                                    "status": {"type": "string"},
                                                    "carrier": {"type": "string"},
                                                },
                                            }
                                        }
                                    },
                                }
                            }
                        }
                    },
                    "/orders/{id}/timeline": {
                        "get": {
                            "responses": {
                                "200": {
                                    "description": "Fulfillment events",
                                    "content": {
                                        "application/json": {
                                            "schema": {
                                                "type": "object",
                                                "properties": {"events": {"type": "array"}},
                                            }
                                        }
                                    },
                                }
                            }
                        }
                    },
                },
            },
            indent=2,
        ),
    },
]
