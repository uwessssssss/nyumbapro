using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NyumbaPro.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AuditFixesDec17 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "PropertyIds",
                table: "Notices",
                type: "text",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Tenants_TenantId",
                table: "Tenants",
                column: "TenantId");

            migrationBuilder.CreateIndex(
                name: "IX_Payments_TenantId_IsMatched_IsReversed",
                table: "Payments",
                columns: new[] { "TenantId", "IsMatched", "IsReversed" });

            migrationBuilder.CreateIndex(
                name: "IX_Payments_TenantId_PaidAt",
                table: "Payments",
                columns: new[] { "TenantId", "PaidAt" });

            migrationBuilder.CreateIndex(
                name: "IX_OutboundMessages_TenantId_CreatedAt",
                table: "OutboundMessages",
                columns: new[] { "TenantId", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_MaintenanceRequests_TenantId_Status",
                table: "MaintenanceRequests",
                columns: new[] { "TenantId", "Status" });

            migrationBuilder.CreateIndex(
                name: "IX_Leases_TenantId_IsActive",
                table: "Leases",
                columns: new[] { "TenantId", "IsActive" });

            migrationBuilder.CreateIndex(
                name: "IX_JournalEntries_TenantId_EntryDate",
                table: "JournalEntries",
                columns: new[] { "TenantId", "EntryDate" });

            migrationBuilder.CreateIndex(
                name: "IX_Invoices_TenantId_IssuedAt",
                table: "Invoices",
                columns: new[] { "TenantId", "IssuedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_Invoices_TenantId_Period",
                table: "Invoices",
                columns: new[] { "TenantId", "Period" });

            migrationBuilder.CreateIndex(
                name: "IX_Expenses_TenantId_IncurredAt",
                table: "Expenses",
                columns: new[] { "TenantId", "IncurredAt" });

            migrationBuilder.CreateIndex(
                name: "IX_CompanySettings_MpesaPaybill",
                table: "CompanySettings",
                column: "MpesaPaybill");

            migrationBuilder.CreateIndex(
                name: "IX_CompanySettings_MpesaTill",
                table: "CompanySettings",
                column: "MpesaTill");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Tenants_TenantId",
                table: "Tenants");

            migrationBuilder.DropIndex(
                name: "IX_Payments_TenantId_IsMatched_IsReversed",
                table: "Payments");

            migrationBuilder.DropIndex(
                name: "IX_Payments_TenantId_PaidAt",
                table: "Payments");

            migrationBuilder.DropIndex(
                name: "IX_OutboundMessages_TenantId_CreatedAt",
                table: "OutboundMessages");

            migrationBuilder.DropIndex(
                name: "IX_MaintenanceRequests_TenantId_Status",
                table: "MaintenanceRequests");

            migrationBuilder.DropIndex(
                name: "IX_Leases_TenantId_IsActive",
                table: "Leases");

            migrationBuilder.DropIndex(
                name: "IX_JournalEntries_TenantId_EntryDate",
                table: "JournalEntries");

            migrationBuilder.DropIndex(
                name: "IX_Invoices_TenantId_IssuedAt",
                table: "Invoices");

            migrationBuilder.DropIndex(
                name: "IX_Invoices_TenantId_Period",
                table: "Invoices");

            migrationBuilder.DropIndex(
                name: "IX_Expenses_TenantId_IncurredAt",
                table: "Expenses");

            migrationBuilder.DropIndex(
                name: "IX_CompanySettings_MpesaPaybill",
                table: "CompanySettings");

            migrationBuilder.DropIndex(
                name: "IX_CompanySettings_MpesaTill",
                table: "CompanySettings");

            migrationBuilder.DropColumn(
                name: "PropertyIds",
                table: "Notices");
        }
    }
}
