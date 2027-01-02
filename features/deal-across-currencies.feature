# @no-touch: no control of its own; it only changes the Deal % the rows already show (worked out in the shop data worker), drawn the same on every screen
# @no-keyboard: no control of its own; it only changes the Deal % the rows already show (worked out in the shop data worker)
@no-touch @no-keyboard
Feature: Deal % across currencies
  As a buyer
  I want an offer judged against the cheapest currency for its item
  So that an offer that is only cheap among diamond shops does not look like a deal

  Background:
    Given golden carrots cost much less in emerald shops than in diamond shops
    When I search for "Golden carrot" in the want field

  Scenario: A diamond offer is judged against the cheaper emerald shops
    Then the offer "64 Golden carrot for 1 Diamond" is a bad deal
    And the deal tooltip of "64 Golden carrot for 1 Diamond" reads "Golden carrot is much cheaper in Emerald shops"

  Scenario: An offer in the cheapest currency is compared with its own shops
    Then the deal tooltip of "16 Golden carrot for 1 Emerald block" reads "Compared with other shops selling Golden carrot for Emerald block"

  Scenario: Dirt renamed "Diamond" is shown as dirt and not judged as diamonds
    Then the offer "64 Golden carrot for 1 Dirt “Diamond”" is listed
    And the offer "64 Golden carrot for 1 Dirt “Diamond”" has no Deal % from other shops

  Scenario: A shop selling dirt renamed "Diamond" shows it as dirt
    When I search for "Diamond" in the want field
    Then the offer "1 Dirt for 1 Emerald" shows the item "Dirt" named "Diamond"

  # With no rate between diamonds and emeralds the emerald shops can't be compared: the diamond
  # offers are judged among themselves (with the rate, the Background's market makes it a bad deal)
  @error
  Scenario: Without an exchange rate, a diamond offer is compared with the other diamond shops
    Given no shop trades diamonds for emeralds
    When I search for "Golden carrot" in the want field
    Then the deal tooltip of "64 Golden carrot for 1 Diamond" reads "Compared with other shops selling Golden carrot for Diamond"
