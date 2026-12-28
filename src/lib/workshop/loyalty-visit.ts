import { prisma } from "@/lib/prisma";
import { hasModule } from "@/lib/modules";
import { registerVisit } from "@/lib/loyalty/service";

/**
 * Entregar una orden cuenta como visita del cliente inscrito en Lealtad. La orden es la llave: entregarla dos veces no suma
 * dos visitas. Si el programa está en pausa o la visita no procede, la entrega queda hecha igual.
 */
export async function loyaltyVisitForDelivery(organizationId: string, orderId: string, userId: string): Promise<boolean> {
  try {
    if (!(await hasModule(organizationId, "LOYALTY"))) return false;
    const order = await prisma.workshopWorkOrder.findFirst({ where: { id: orderId, organizationId, estado: "ENTREGADA" }, select: { customerId: true } });
    const member = order && await prisma.loyaltyMember.findFirst({ where: { organizationId, customerId: order.customerId, isSelected: true }, select: { id: true } });
    if (!member) return false;
    await registerVisit({ organizationId, memberId: member.id, branchId: null, employeeUserId: userId, saleAmount: null, idempotencyKey: `workshop-order:${orderId}` });
    return true;
  } catch (error) {
    console.error("[workshop/loyalty] visita no registrada", error instanceof Error ? error.message : "error");
    return false;
  }
}
